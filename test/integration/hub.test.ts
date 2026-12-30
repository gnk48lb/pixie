/** Several sessions at once, against real pi processes. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type HubOptions, SessionHub } from '../../src/main/hub.ts'
import { configuredSessionDir, listSavedSessions } from '../../src/main/sessions.ts'
import { initialView, reduce, type View } from '../../src/shared/view.ts'
import { createSandbox, piCli, repo, type Sandbox } from './sandbox.ts'

let box: Sandbox
let hubs: SessionHub[] = []
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(async () => {
  await Promise.all(hubs.splice(0).map((hub) => hub.closeAll()))
  await box.dispose()
})

function start(options: Partial<HubOptions> = {}) {
  const views = new Map<string, View>()
  const listeners = new Set<() => void>()
  const hub = new SessionHub({
    launch: () => ({ node: process.execPath, cli: piCli }),
    env: () => box.env,
    emit: (session, events) => {
      let view = views.get(session) ?? initialView
      for (const event of events) view = reduce(view, event)
      views.set(session, view)
      for (const listener of [...listeners]) listener()
    },
    ...options,
  })
  hubs.push(hub)
  const view = (session: string) => views.get(session) ?? initialView
  const until = (check: () => boolean) =>
    new Promise<void>((resolve, reject) => {
      const test = () => {
        if (!check()) return
        listeners.delete(test)
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => reject(new Error(`Timed out: ${JSON.stringify([...views])}`)), 30_000)
      listeners.add(test)
      test()
    })
  const said = (session: string) =>
    view(session).items.flatMap((item) =>
      item.kind === 'user'
        ? [item.text]
        : item.kind === 'assistant'
          ? item.blocks.flatMap((block) => (block?.kind === 'text' ? [block.text] : []))
          : [],
    )
  const answered = (session: string, text: string) => until(() => !view(session).running && said(session).includes(text))
  return { hub, view, until, said, answered }
}

describe('session hub', () => {
  it('keeps one run going while another session is used', async () => {
    const { hub, view, said, until, answered } = start()
    box.model.queue({ text: 'slow '.repeat(60), delayMs: 40 }, { text: 'Quick answer.' })
    const first = hub.open(box.project, [])
    await hub.send(first, 'take your time', [], 'steer')
    await until(() => view(first).running)

    const second = hub.open(box.project, [])
    hub.activate(second)
    await hub.send(second, 'be quick', [], 'steer')
    await answered(second, 'Quick answer.')
    expect(view(first).running).toBe(true)
    expect(hub.busy).toBe(1)

    await until(() => !view(first).running)
    expect(said(first)[0]).toBe('take your time')
    expect(said(second)).toEqual(['be quick', 'Quick answer.'])
  })

  it('puts an unused process to sleep and resumes its session on the next message', async () => {
    const { hub, view, said, answered } = start({ idleMs: 0 })
    box.model.queue({ text: 'First answer.' }, { text: 'Second answer.' })
    const session = hub.open(box.project, [])
    hub.activate(session)
    await hub.send(session, 'first question', [], 'steer')
    await answered(session, 'First answer.')
    expect(hub.processes).toBe(1)

    hub.activate(null)
    expect(hub.processes).toBe(0)

    await hub.send(session, 'second question', [], 'steer')
    await answered(session, 'Second answer.')
    expect(JSON.stringify(box.model.requests.at(-1))).toContain('first question')
    expect(said(session)).toEqual(['first question', 'First answer.', 'second question', 'Second answer.'])
    expect(view(session).exit).toBeNull()
  })

  it('leaves alone a session that is waiting for an answer', async () => {
    const { hub, view, until, answered } = start({ idleMs: 0, maxIdle: 0 })
    box.model.queue({ tools: [{ name: 'bash', args: { command: 'echo danger' } }] }, { text: 'Done.' })
    const session = hub.open(box.project, [])
    hub.activate(session)
    await hub.send(session, 'do it', [], 'steer')
    await until(() => view(session).dialogs.length === 1)

    hub.activate(null)
    expect(hub.processes).toBe(1)
    hub.answerDialog(session, view(session).dialogs[0]!.id, { value: 'Allow once' })
    await answered(session, 'Done.')
  })

  it('finds an open session by its file and reopens a saved one with its history', async () => {
    const { hub, view, said, until, answered } = start()
    box.model.queue({ text: 'Remembered.' })
    const session = hub.open(box.project, [])
    await hub.send(session, 'remember this', [], 'steer')
    await answered(session, 'Remembered.')
    await until(() => view(session).info?.sessionFile != null)
    const file = view(session).info!.sessionFile!
    expect(hub.find(file)).toEqual({ session, dir: box.project })

    await hub.closeAll()
    expect(hub.find(file)).toBeNull()
    const resumed = hub.open(box.project, [], file)
    expect(view(resumed).loading).toBe(true)
    // Said at once, not when pi has started, so the list can tell which saved session this is.
    expect(view(resumed)).toMatchObject({ file, info: null })
    await until(() => !view(resumed).loading)
    expect(said(resumed)).toEqual(['remember this', 'Remembered.'])
  })

  it('refuses requests for a session it does not have', async () => {
    const { hub } = start()
    await expect(hub.send('s99', 'hello', [], 'steer')).rejects.toThrow('Unknown session')
  })
})

describe('saved sessions', () => {
  const options = () => ({
    node: process.execPath,
    helper: join(repo, 'src', 'helpers', 'list-sessions.mjs'),
    pi: join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist'),
    cache: join(box.root, 'sessions-cache.json'),
    env: box.env,
  })

  it('lists what pi has saved, newest first', async () => {
    expect((await listSavedSessions(options())).sessions).toEqual([])
    const { hub, answered } = start()
    box.model.queue({ text: 'One.' }, { text: 'Two.' })
    const first = hub.open(box.project, [])
    await hub.send(first, 'the older\nquestion', [], 'steer')
    await answered(first, 'One.')
    const second = hub.open(box.project, [])
    await hub.send(second, 'the newer question', [], 'steer')
    await answered(second, 'Two.')

    const { sessions: listed } = await listSavedSessions(options())
    expect(listed.map((session) => session.title)).toEqual(['the newer question', 'the older question'])
    expect(listed[0]!.dir).toBe(box.project)
    expect(hub.find(listed[0]!.file)).toEqual({ session: second, dir: box.project })
  })

  it('closes an idle session so its file can be deleted, and not one at work', async () => {
    const { hub, view, answered } = start()
    box.model.queue({ text: 'Done.' })
    const session = hub.open(box.project, [])
    await hub.send(session, 'remember this', [], 'steer')
    await answered(session, 'Done.')
    const file = view(session).info!.sessionFile!

    box.model.queue({ text: 'Slow.', delayMs: 3000 })
    await hub.send(session, 'take your time', [], 'steer')
    await expect.poll(() => hub.busy).toBe(1)
    await expect(hub.forget(file)).rejects.toThrow('still working')

    await answered(session, 'Slow.')
    await expect.poll(() => hub.busy).toBe(0)
    expect(await hub.forget(file)).toEqual([session])
    expect(hub.find(file)).toBeNull()
    expect(hub.processes).toBe(0)
    rmSync(file)
    expect((await listSavedSessions(options())).sessions).toEqual([])
  })

  it('follows a session folder set in pi’s settings', async () => {
    const elsewhere = join(box.root, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(
      join(box.agent, 'settings.json'),
      JSON.stringify({ defaultProvider: 'mock', defaultModel: 'mock-model', sessionDir: elsewhere }),
    )
    expect(configuredSessionDir(box.env)).toBe(elsewhere)
    const { hub, answered } = start()
    box.model.queue({ text: 'Stored.' })
    const session = hub.open(box.project, [])
    await hub.send(session, 'store this', [], 'steer')
    await answered(session, 'Stored.')

    const { sessions: listed } = await listSavedSessions(options())
    expect(listed.map((each) => each.title)).toEqual(['store this'])
    expect(listed[0]!.file.startsWith(elsewhere)).toBe(true)
  })
})

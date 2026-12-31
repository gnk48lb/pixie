/** Titles for new sessions, with real pi processes: the session's own and the one that does the naming. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionHub } from '../../src/main/hub.ts'
import { Namer } from '../../src/main/naming.ts'
import { initialView, reduce, type View } from '../../src/shared/view.ts'
import { createSandbox, piCli, type Sandbox } from './sandbox.ts'

let box: Sandbox
let namer: Namer
let hubs: SessionHub[] = []
let lines: string[]

beforeEach(async () => {
  box = await createSandbox()
  lines = []
  namer = newNamer()
})
afterEach(async () => {
  await Promise.all(hubs.splice(0).map((hub) => hub.closeAll()))
  await namer.close()
  await box.dispose()
})

const launch = () => ({ node: process.execPath, cli: piCli })
const newNamer = (timeoutMs?: number) =>
  new Namer({ launch, env: () => box.env, cwd: join(box.root, 'pincers-data'), timeoutMs })
const mock = { provider: 'mock', id: 'mock-model' }

function start() {
  const views = new Map<string, View>()
  const listeners = new Set<() => void>()
  const hub = new SessionHub({
    launch,
    env: () => box.env,
    emit: (session, events) => {
      let view = views.get(session) ?? initialView
      for (const event of events) view = reduce(view, event)
      views.set(session, view)
      for (const listener of [...listeners]) listener()
    },
    title: (message, model) => namer.title(message, model),
    log: (line) => {
      lines.push(line)
      for (const listener of [...listeners]) listener()
    },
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
      const timer = setTimeout(() => reject(new Error(`Timed out: ${JSON.stringify({ lines, views: [...views] })}`)), 30_000)
      listeners.add(test)
      test()
    })
  /** Sends a message and waits for the run it starts to end. */
  const say = async (session: string, text: string) => {
    const replies = () => view(session).items.filter((item) => item.kind === 'assistant').length
    const before = replies()
    await hub.send(session, text, [], 'steer')
    await until(() => !view(session).running && replies() > before)
  }
  const name = (session: string) => view(session).info?.sessionName ?? null
  const file = (session: string) => view(session).info!.sessionFile!
  return { hub, view, until, say, name, file }
}

const names = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.includes('"session_info"'))
    .map((line) => (JSON.parse(line) as { name?: string }).name)

describe('naming a new session', () => {
  it('gives it a title from its first message, asked for without tools or the user’s instructions', async () => {
    const { hub, say, until, name, file } = start()
    box.model.titles.push({ text: '<think>what is it about</think>\n\n**“修导出乱码”**\n' })
    const session = hub.open(box.project, [])
    await say(session, `导出的 CSV 是乱码 ${'长'.repeat(3000)} tail-of-the-message`)
    await until(() => name(session) === '修导出乱码')

    expect(names(file(session))).toEqual(['修导出乱码'])
    const [request] = box.model.titleRequests
    expect(request!.tools).toBeUndefined()
    const sent = JSON.stringify(request!.messages)
    expect(sent).toContain('<first_message>\\n导出的 CSV 是乱码')
    expect(sent).not.toContain('tail-of-the-message')
    expect(sent).not.toContain('MARK-')
    expect(request!.model).toBe('mock-model')
    // The session itself is given them, so their absence above means something.
    expect(JSON.stringify(box.model.requests[0])).toContain('MARK-AGENTS-FILE')
    expect(JSON.stringify(box.model.requests[0])).toContain('MARK-APPEND-SYSTEM')

    // Only the first message names a session.
    await say(session, 'and again')
    expect(box.model.titleRequests).toHaveLength(1)
  })

  it('leaves alone a saved session, and one that has a name', async () => {
    const first = start()
    const session = first.hub.open(box.project, [])
    await first.say(session, 'no title is made for this one')
    await first.until(() => lines.length === 1)
    const file = first.file(session)
    await first.hub.closeAll()

    box.model.titles.push({ text: 'Not wanted' })
    const second = start()
    const saved = second.hub.open(box.project, [], file)
    await second.until(() => !second.view(saved).loading && second.view(saved).items.length > 0)
    await second.say(saved, 'more of the old session')
    expect(second.name(saved)).toBeNull()

    const named = second.hub.open(box.project, [])
    await second.hub.send(named, '/rename Chosen by hand', [], 'steer')
    await second.say(named, 'the first thing said')
    expect(second.name(named)).toBe('Chosen by hand')
    expect(box.model.titleRequests).toHaveLength(1)
  })

  it('does not name another conversation the process moved to meanwhile, and names that one in its turn', async () => {
    const { hub, say, until, name, file } = start()
    box.model.titles.push({ text: 'For the first conversation', delayMs: 700 }, { text: 'For the second' })
    const session = hub.open(box.project, [])
    await say(session, 'one')
    const before = file(session)
    // The naming is under way, which is not being busy.
    expect(hub.busy).toBe(0)
    await hub.send(session, '/fresh', [], 'steer')
    await until(() => file(session) !== before && lines.length === 1)
    expect(lines[0]).toContain('moved on')
    expect(name(session)).toBeNull()
    expect(names(before)).toEqual([])

    await say(session, 'two')
    await until(() => name(session) === 'For the second')
  })

  it('drops the title of a session that was deleted meanwhile', async () => {
    const { hub, say, until, file } = start()
    box.model.titles.push({ text: 'Too late', delayMs: 700 })
    const session = hub.open(box.project, [])
    await say(session, 'one')
    const path = file(session)
    await hub.forget(path)
    await until(() => lines.length === 1)
    expect(lines[0]).toContain('closed')
    expect(names(path)).toEqual([])
  })

  it('leaves the conversation as it is when no title can be had', async () => {
    const { hub, view, say, until, name } = start()
    box.model.titles.push({ status: 400 })
    const session = hub.open(box.project, [])
    await say(session, 'hello')
    await until(() => lines.length === 1)
    expect(lines[0]).toContain('No title today.')
    expect(name(session)).toBeNull()
    expect(view(session).toasts).toEqual([])
    expect(view(session).exit).toBeNull()
    await say(session, 'still here')
    expect(box.model.titleRequests).toHaveLength(1)
  })

  it('gives up on a model that is too slow, and ends what still runs when closed', async () => {
    box.model.titles.push({ text: 'slow', delayMs: 20_000 }, { text: 'slow', delayMs: 20_000 })
    const hasty = newNamer(2000)
    await expect(hasty.title('hello', mock)).rejects.toThrow('it took too long')

    const waiting = namer.title('hello', mock)
    const rejected = expect(waiting).rejects.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await namer.close()
    await rejected
  })

  it('says why when the provider is one only an extension knows', async () => {
    await expect(namer.title('hello', { provider: 'from-an-extension', id: 'x' })).rejects.toThrow('Unknown provider')
    expect(box.model.titleRequests).toEqual([])
  })
})

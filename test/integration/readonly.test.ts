/**
 * Pincers promises to leave the user's pi configuration alone. These tests compare the whole config folder
 * before and after using every backend operation, so that any new write shows up, pi's own included.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readSaid } from '../../src/main/export.ts'
import { listModels } from '../../src/main/models.ts'
import { Namer } from '../../src/main/naming.ts'
import { listSavedSessions } from '../../src/main/sessions.ts'
import { changes, createSandbox, piCli, repo, type Sandbox, snapshot } from './sandbox.ts'

let box: Sandbox
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(async () => {
  await box.dispose()
})

/** Everything the UI can ask of the backend. */
async function useEverything(): Promise<void> {
  box.model.queue(
    { tools: [{ name: 'bash', args: { command: 'echo danger' } }] },
    { text: 'Done.' },
    { text: 'word '.repeat(100), delayMs: 40 },
  )
  const run = await box.open()
  await run.session.send('Do it', [], 'steer')
  const asked = await run.until((view) => view.dialogs.length === 1)
  run.session.answerDialog(asked.dialogs[0]!.id, { value: 'Allow once' })
  await run.settled()

  // What naming a new session does: a pi of its own, then the name in the session.
  const namer = new Namer({ launch: () => ({ node: process.execPath, cli: piCli }), env: () => box.env, cwd: join(box.root, 'data') })
  box.model.titles.push({ text: 'Echo a warning' })
  const { id, model } = await run.session.conversation()
  expect(await run.session.nameConversation(id, await namer.title('Do it', model!))).toBe(true)

  // What the settings page asks, to offer a model for naming.
  await listModels({ launch: { node: process.execPath, cli: piCli }, env: box.env, cwd: join(box.root, 'data') })

  await run.session.commands()
  await run.session.send('/plan-demo', [], 'steer')
  await run.session.send('Again', [], 'steer')
  await run.until((view) => view.running)
  await run.session.send('queued', [], 'followUp')
  await run.session.clearQueue()
  await run.session.stop()
  await run.settled()

  await run.session.models()
  await run.session.setModel('mock', 'mock-mini')
  await run.session.setThinkingLevel('low')
  await run.session.send('/fresh', [], 'steer')
  await run.session.send('Fresh start', [], 'steer')
  await run.settled()
  const file = run.session.sessionFile!
  await run.session.close()

  const resumed = await box.open(['--session', file])
  await resumed.session.loadHistory()
  await resumed.session.close()

  const { sessions: listed } = await listSavedSessions({
    node: process.execPath,
    helper: join(repo, 'src', 'helpers', 'list-sessions.mjs'),
    pi: join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist'),
    cache: join(box.root, 'sessions-cache.json'),
    env: box.env,
  })
  expect(listed.length).toBeGreaterThan(0)

  // What exporting a session reads.
  const said = await readSaid({
    node: process.execPath,
    helper: join(repo, 'src', 'helpers', 'read-session.mjs'),
    pi: join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist'),
    env: box.env,
    file: listed[0]!.file,
  })
  expect(said.length).toBeGreaterThan(0)
}

const outsideSessions = (paths: string[]) => paths.filter((path) => !path.startsWith('sessions/'))

it('leaves every existing file as it was', async () => {
  const before = snapshot(box.agent)
  await useEverything()
  const after = changes(before, snapshot(box.agent))

  expect(after.changed).toEqual([])
  expect(after.removed).toEqual([])
  // pi creates its two empty caches on first start.
  expect(outsideSessions(after.added)).toEqual(['auth.json', 'models-store.json'])
  for (const file of outsideSessions(after.added)) expect(readFileSync(join(box.agent, file), 'utf8').trim()).toBe('{}')
  expect(after.added.some((path) => path.endsWith('.jsonl'))).toBe(true)
  expect(existsSync(join(box.project, '.pi'))).toBe(false)
})

// pi rewrites outdated config whenever it starts, in a terminal as much as under Pincers. The list is
// exactly what the pinned pi does; a longer one after an upgrade must be looked at.
it('adds only pi’s own startup migrations on an old config', async () => {
  writeFileSync(
    join(box.agent, 'settings.json'),
    JSON.stringify({
      defaultProvider: 'mock',
      defaultModel: 'mock-model',
      queueMode: 'all',
      apiKeys: { openai: 'sk-test-not-real' },
    }),
  )
  writeFileSync(join(box.agent, 'keybindings.json'), JSON.stringify({ submit: 'enter', cursorUp: ['up'] }))
  mkdirSync(join(box.agent, 'commands'))
  writeFileSync(join(box.agent, 'commands', 'hi.md'), 'Say hi\n')

  const before = snapshot(box.agent)
  await useEverything()
  const after = changes(before, snapshot(box.agent))

  expect(after.changed).toEqual(['keybindings.json', 'settings.json'])
  expect(after.removed).toEqual(['commands/', 'commands/hi.md'])
  expect(outsideSessions(after.added)).toEqual(['auth.json', 'models-store.json', 'prompts/', 'prompts/hi.md'])
})

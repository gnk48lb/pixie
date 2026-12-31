import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readSaid } from '../../src/main/export.ts'
import { createSandbox, repo, type Sandbox } from './sandbox.ts'

let box: Sandbox
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(() => box.dispose())

const read = (file: string) =>
  readSaid({
    node: process.execPath,
    helper: join(repo, 'src', 'helpers', 'read-session.mjs'),
    pi: join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist'),
    env: box.env,
    file,
  })

const timestamp = new Date(Date.UTC(2026, 0, 1)).toISOString()

function session(name: string, ...entries: object[]): string {
  const dir = join(box.agent, 'sessions', '--project--')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.jsonl`)
  writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''))
  return file
}

const header = (version?: number) => ({ type: 'session', version, id: 's', timestamp, cwd: box.project })
const text = (value: string) => ({ type: 'text', text: value })
const entry = (id: string | undefined, parentId: string | null | undefined, role: string, content: unknown) => ({
  type: 'message',
  id,
  parentId,
  timestamp,
  message: { role, content, timestamp: 0 },
})

describe('reading a session to export it', () => {
  it('reads what pi has just written, without the tools and the thinking', async () => {
    const run = await box.open()
    box.model.queue(
      { thinking: 'I should look.', text: 'Looking.', tools: [{ name: 'bash', args: { command: 'echo hidden' } }] },
      { thinking: 'Now answer.', text: 'There is nothing.' },
    )
    await run.session.send('Look around', [], 'steer')
    const view = await run.settled()
    const file = view.info!.sessionFile!
    const before = readFileSync(file, 'utf8')

    expect(await read(file)).toEqual([
      { role: 'user', text: 'Look around', images: 0 },
      { role: 'assistant', text: 'Looking.', images: 0 },
      { role: 'assistant', text: 'There is nothing.', images: 0 },
    ])
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('follows the branch pi would carry on from', async () => {
    const file = session(
      'tree',
      header(3),
      entry('a', null, 'user', [text('first question')]),
      entry('b', 'a', 'assistant', [text('one part'), { type: 'thinking', thinking: 'hmm' }, text('and another')]),
      entry('c', 'b', 'user', [text('a turn that was taken back')]),
      entry('d', 'b', 'user', [text('asked again'), { type: 'image', data: 'x', mimeType: 'image/png' }]),
    )
    expect(await read(file)).toEqual([
      { role: 'user', text: 'first question', images: 0 },
      { role: 'assistant', text: 'one part\n\nand another', images: 0 },
      { role: 'user', text: 'asked again', images: 1 },
    ])
  })

  it('reads a file from an older pi and leaves it as it was', async () => {
    // Version 1 had no ids; pi rewrites such a file when it opens it.
    const file = session(
      'old',
      header(),
      entry(undefined, undefined, 'user', 'old question'),
      entry(undefined, undefined, 'assistant', [text('old answer')]),
    )
    const before = readFileSync(file, 'utf8')
    expect(await read(file)).toEqual([
      { role: 'user', text: 'old question', images: 0 },
      { role: 'assistant', text: 'old answer', images: 0 },
    ])
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('says why a file cannot be read', async () => {
    await expect(read(session('empty'))).rejects.toThrow('not a pi session')
    await expect(read(join(box.root, 'gone.jsonl'))).rejects.toThrow('not a pi session')
  })
})

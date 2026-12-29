import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cachedSessions, isSessionFile, listSavedSessions } from '../../src/main/sessions.ts'
import { createSandbox, repo, type Sandbox } from './sandbox.ts'

let box: Sandbox
beforeEach(async () => {
  box = await createSandbox()
})
afterEach(() => box.dispose())

const options = (cache = 'cache.json') => ({
  node: process.execPath,
  helper: join(repo, 'src', 'helpers', 'list-sessions.mjs'),
  pi: join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist'),
  env: box.env,
  cache: join(box.root, cache),
})

const line = (entry: object) => `${JSON.stringify(entry)}\n`
const at = (minute: number) => Date.UTC(2026, 0, 1, 0, minute)
const message = (minute: number, role: 'user' | 'assistant', text: string) =>
  line({ type: 'message', id: `m${minute}`, parentId: null, timestamp: new Date(at(minute)).toISOString(), message: { role, content: [{ type: 'text', text }], timestamp: at(minute) } })

/** A session file as pi writes it, in the folder pi keeps for `project`. */
function session(project: string, name: string, ...entries: string[]): string {
  const dir = join(box.agent, 'sessions', `--${project}--`)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.jsonl`)
  writeFileSync(file, line({ type: 'session', version: 3, id: name, timestamp: new Date(at(0)).toISOString(), cwd: join(box.root, project) }) + entries.join(''))
  return file
}

/** What a reading of everything from scratch gives, to hold a later one against. */
async function fromScratch() {
  rmSync(join(box.root, 'scratch.json'), { force: true })
  return (await listSavedSessions(options('scratch.json'))).sessions
}

describe('listing again', () => {
  it('reads only what changed, and gets what reading everything would', async () => {
    const renamed = session('one', 'a', message(1, 'user', 'first question'), message(2, 'assistant', 'answer'))
    const grown = session('one', 'b', message(3, 'user', 'second question'))
    const gone = session('two', 'c', message(4, 'user', 'to be deleted'))
    session('two', 'd', message(5, 'user', 'left alone'))
    // Neither is a session to show: one has no folder, the other is not a session at all.
    writeFileSync(join(box.agent, 'sessions', '--two--', 'e.jsonl'), line({ type: 'session', version: 3, id: 'e', timestamp: new Date(at(0)).toISOString() }))
    writeFileSync(join(box.agent, 'sessions', '--two--', 'f.jsonl'), 'not json\n')

    const first = await listSavedSessions(options())
    expect(first.stats).toMatchObject({ files: 6, full: true })
    expect(first.sessions.map((each) => each.title)).toEqual(['left alone', 'to be deleted', 'second question', 'first question'])
    expect(cachedSessions(options().cache)).toEqual({ sessions: first.sessions, root: join(box.agent, 'sessions') })

    const again = await listSavedSessions(options())
    expect(again.stats).toMatchObject({ read: 0, full: false })
    expect(again.sessions).toEqual(first.sessions)

    appendFileSync(renamed, line({ type: 'session_info', id: 'n1', parentId: null, timestamp: new Date(at(6)).toISOString(), name: 'A name of its own' }))
    appendFileSync(grown, message(7, 'assistant', 'more'))
    rmSync(gone)
    session('three', 'g', message(8, 'user', 'brand new'))
    // As after a message with only a picture.
    session('three', 'h', line({ type: 'message', id: 'm9', parentId: null, timestamp: new Date(at(9)).toISOString(), message: { role: 'user', content: [], timestamp: at(9) } }))

    const next = await listSavedSessions(options())
    expect(next.stats).toMatchObject({ read: 4, full: false })
    expect(next.sessions.map((each) => each.title)).toEqual(['Untitled', 'brand new', 'second question', 'left alone', 'A name of its own'])
    expect(next.sessions).toEqual(await fromScratch())
    // The copies pi read are gone again.
    expect(readdirSync(box.root).filter((name) => name.includes('reading'))).toEqual([])
  })

  it('reads everything again when the cache is unreadable', async () => {
    session('one', 'a', message(1, 'user', 'kept'))
    writeFileSync(options().cache, '{ half a file')
    expect(cachedSessions(options().cache)).toEqual({ sessions: [], root: '' })
    const listed = await listSavedSessions(options())
    expect(listed.stats.full).toBe(true)
    expect(listed.sessions).toHaveLength(1)
  })
})

describe('isSessionFile', () => {
  const root = join('home', 'sessions')
  it('accepts only session files under pi’s folder for them', () => {
    expect(isSessionFile(join(root, '--x--', 'a.jsonl'), root)).toBe(true)
    expect(isSessionFile(join(root, 'a.jsonl'), root)).toBe(true)
    expect(isSessionFile(join(root, '..', 'settings.jsonl'), root)).toBe(false)
    expect(isSessionFile(join(root, 'a.json'), root)).toBe(false)
    expect(isSessionFile(join('elsewhere', 'a.jsonl'), root)).toBe(false)
    expect(isSessionFile(join(root, 'a.jsonl'), '')).toBe(false)
  })
})

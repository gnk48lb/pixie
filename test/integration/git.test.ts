import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readChanges } from '../../src/main/git.ts'
import type { Changes } from '../../src/shared/protocol.ts'
import { cleanEnv } from './env.ts'

let root: string
let repo: string
let env: NodeJS.ProcessEnv

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pincers-git-'))
  // A name with a space and Chinese characters, like many real folders.
  repo = join(root, '笔记 notes')
  mkdirSync(repo)
  env = cleanEnv({ HOME: root, USERPROFILE: root })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', ...args], { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' })
const write = (name: string, text: string | Buffer) => writeFileSync(join(repo, name), text)

function files(changes: Changes) {
  if (!changes.ok) throw new Error(`no changes: ${changes.reason}`)
  return Object.fromEntries(changes.files.map((file) => [file.path, file]))
}

const text = (changes: Changes, path: string) => files(changes)[path]!.hunks.flatMap((hunk) => hunk.lines.map((line) => `${line.kind} ${line.text}`))

describe('readChanges', () => {
  it('reports what differs from the last commit and writes nothing', async () => {
    git('init', '--quiet')
    write('a.txt', 'one\ntwo\n')
    write('旧 名.txt', 'kept\ncontent\nhere\n')
    write('gone.txt', 'bye\n')
    write('same.txt', 'same\n')
    git('add', '--all')
    git('commit', '--quiet', '--message', 'Start')
    write('a.txt', 'one\n2\n')
    git('mv', '旧 名.txt', '新 名.txt')
    rmSync(join(repo, 'gone.txt'))
    // Only the time stamp changes, which git would have to write to the index to forget.
    utimesSync(join(repo, 'same.txt'), new Date(), new Date(Date.now() + 5000))
    write('说明.md', '# 说明\n')
    write('data.bin', Buffer.from([0, 1, 2]))
    const index = readFileSync(join(repo, '.git', 'index'))

    const changes = await readChanges(repo, env)

    expect(Object.keys(files(changes))).toEqual(['a.txt', 'data.bin', 'gone.txt', '新 名.txt', '说明.md'])
    expect(files(changes)['a.txt']).toMatchObject({ status: 'modified', additions: 1, deletions: 1 })
    expect(text(changes, 'a.txt')).toEqual(['context one', 'remove two', 'add 2'])
    expect(files(changes)['新 名.txt']).toMatchObject({ status: 'renamed', oldPath: '旧 名.txt', additions: 0 })
    expect(files(changes)['gone.txt']).toMatchObject({ status: 'deleted', deletions: 1 })
    expect(files(changes)['说明.md']).toMatchObject({ status: 'untracked', additions: 1 })
    expect(files(changes)['data.bin']).toMatchObject({ status: 'untracked', omitted: 'binary' })
    expect(readFileSync(join(repo, '.git', 'index')).equals(index)).toBe(true)
  })

  it('tells a plain folder from a repository, and lists files before the first commit', async () => {
    expect(await readChanges(repo, env)).toEqual({ ok: false, reason: 'not-a-repo' })
    git('init', '--quiet')
    write('new.txt', 'hello\n')
    git('add', 'new.txt')
    expect(files(await readChanges(repo, env))['new.txt']).toMatchObject({ status: 'added', additions: 1 })
  })

  it('runs none of the programs a repository names in its own config', async () => {
    git('init', '--quiet')
    write('a.txt', 'one\n')
    write('.gitattributes', '*.txt filter=trap diff=trap\n')
    git('add', '--all')
    git('commit', '--quiet', '--message', 'Start')
    // Each trap leaves a mark when git runs it. git starts them with a shell, on Windows too.
    const mark = (name: string) => `echo ran >> '${join(root, name).replaceAll('\\', '/')}'`
    git('config', 'filter.trap.clean', `${mark('clean')}; cat`)
    git('config', 'filter.trap.smudge', `${mark('smudge')}; cat`)
    git('config', 'diff.trap.textconv', `${mark('textconv')}; cat`)
    git('config', 'diff.external', mark('external'))
    git('config', 'core.fsmonitor', mark('fsmonitor'))
    write('a.txt', 'two\n')
    const sprung = () => ['clean', 'smudge', 'textconv', 'external', 'fsmonitor'].filter((name) => existsSync(join(root, name)))
    // The traps are live: an ordinary git command springs them.
    git('status')
    git('diff')
    expect(sprung()).toEqual(expect.arrayContaining(['clean', 'fsmonitor']))
    for (const name of sprung()) rmSync(join(root, name))

    const changes = await readChanges(repo, env)

    expect(sprung()).toEqual([])
    expect(text(changes, 'a.txt')).toEqual(['remove one', 'add two'])
  })
})

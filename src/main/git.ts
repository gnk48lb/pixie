/**
 * What changed in the project folder since its last commit, read with the user's git. Nothing here
 * writes to the repository, and whatever the repository's own config could make git run is off.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, readFile, readlink } from 'node:fs/promises'
import { devNull } from 'node:os'
import { dirname, join } from 'node:path'
import { parsePatch, parseRaw, type PatchFile } from '../shared/gitDiff.ts'
import type { ChangedFile, Changes } from '../shared/protocol.ts'
import { findOnPath } from './which.ts'

const MAX_FILES = 500
const MAX_ROWS_PER_FILE = 3000
const MAX_ROWS = 20_000
const MAX_UNTRACKED_BYTES = 512 * 1024
const MAX_OUTPUT = 16 * 1024 * 1024
const TIMEOUT = 20_000

/** Environment variables are case-insensitive on Windows, but a copy of them is not. */
function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env[Object.keys(env).find((key) => key.toUpperCase() === name.toUpperCase()) ?? name]
}

export function findGit(env: NodeJS.ProcessEnv): string | null {
  const found = findOnPath('git', env)
  if (found || process.platform !== 'win32') return found
  // Git for Windows can be installed without putting itself on PATH.
  const programs = variable(env, 'ProgramFiles')
  const local = variable(env, 'LOCALAPPDATA')
  const installs = [programs && join(programs, 'Git'), local && join(local, 'Programs', 'Git')]
  return installs.flatMap((root) => (root ? [join(root, 'cmd', 'git.exe')] : [])).find((file) => existsSync(file)) ?? null
}

function gitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result = { ...env }
  // These would point git somewhere else than the folder it is started in.
  for (const key of Object.keys(result)) {
    if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|NAMESPACE|CONFIG_PARAMETERS)$/i.test(key)) delete result[key]
  }
  return {
    ...result,
    GIT_OPTIONAL_LOCKS: '0',
    // A partial clone would otherwise fetch what it lacks, running whatever its remote names.
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_TERMINAL_PROMPT: '0',
  }
}

interface Ran {
  code: number
  stdout: string
  stderr: string
  tooBig: boolean
}

type Git = (args: string[], input?: string) => Promise<Ran>

function runner(file: string, cwd: string, env: NodeJS.ProcessEnv, config: string[]): Git {
  return (args, input) =>
    new Promise((resolve) => {
      const child = execFile(
        file,
        ['--no-pager', ...config.flatMap((entry) => ['-c', entry]), ...args],
        { cwd, env, maxBuffer: MAX_OUTPUT, timeout: TIMEOUT, windowsHide: true },
        (error, stdout, stderr) => {
          const code = !error ? 0 : typeof error.code === 'number' ? error.code : -1
          const tooBig = !!error && String(error.code) === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          resolve({ code, stdout, stderr: stderr || error?.message || '', tooBig })
        },
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    })
}

class GitFailed extends Error {}

/** The output of a command that has to succeed. */
async function output(git: Git, args: string[]): Promise<string> {
  const ran = await git(args)
  if (ran.code !== 0) throw new GitFailed(ran.stderr.trim().split('\n').slice(0, 4).join('\n'))
  return ran.stdout
}

function inRepository(dir: string): boolean {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true
    if (dirname(at) === at) return false
  }
}

const CONFIG = [
  'core.fsmonitor=false',
  `core.hooksPath=${devNull}`,
  'core.quotepath=false',
  'diff.suppressBlankEmpty=false',
]

/**
 * Settings that switch off the content filters the repository's own config defines. git runs them to
 * compare a file, and unlike the user's own (such as git-lfs) they come with the folder.
 */
async function filtersOff(git: Git): Promise<string[]> {
  const ran = await git(['config', '--show-scope', '--name-only', '-z', '--get-regexp', '^filter\\.'])
  // 1 is "no such setting".
  if (ran.code !== 0 && ran.code !== 1) throw new GitFailed(ran.stderr.trim())
  const fields = ran.stdout.split('\0')
  const names = new Set<string>()
  for (let at = 0; at + 1 < fields.length; at += 2) {
    if (fields[at] !== 'local' && fields[at] !== 'worktree') continue
    const key = fields[at + 1]!
    const name = key.slice('filter.'.length, key.lastIndexOf('.'))
    if (name) names.add(name)
  }
  return [...names].flatMap((name) => {
    // `-c` splits at the first `=`, so such a filter could not be switched off.
    if (name.includes('=')) throw new GitFailed(`This repository defines a git filter Pincers will not run: ${name}`)
    return ['clean=', 'smudge=', 'process=', 'required=false'].map((entry) => `filter.${name}.${entry}`)
  })
}

async function tracked(git: Git, tree: string): Promise<ChangedFile[]> {
  const args = ['diff-index', '-M', '--relative', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty']
  const range = [tree, '--', '.']
  const entries = parseRaw(await output(git, [...args, '--raw', '-z', ...range]))
  const ran = await git([...args, '-p', '--no-color', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', ...range])
  if (ran.code !== 0 && !ran.tooBig) throw new GitFailed(ran.stderr.trim())
  const patches: Map<string, PatchFile> | null = ran.tooBig ? null : parsePatch(ran.stdout)

  return entries.flatMap((entry): ChangedFile[] => {
    const { path, oldPath, status } = entry
    const file: ChangedFile = { path, oldPath, status, additions: 0, deletions: 0, hunks: [] }
    if (!patches) return [{ ...file, omitted: 'large' }]
    const patch = patches.get(path)
    // git lists a file whose time stamp changed until the index is refreshed, which would write to it.
    if (!patch) return status === 'modified' && !entry.modeChanged ? [] : [file]
    if (patch.binary) return [{ ...file, omitted: 'binary' }]
    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.kind === 'add') file.additions++
        else if (line.kind === 'remove') file.deletions++
      }
    }
    return [{ ...file, hunks: patch.hunks }]
  })
}

function unread(path: string): ChangedFile {
  return { path, status: 'untracked', additions: 0, deletions: 0, omitted: 'large', hunks: [] }
}

async function untracked(dir: string, path: string): Promise<ChangedFile> {
  const file: ChangedFile = { path, status: 'untracked', additions: 0, deletions: 0, hunks: [] }
  // git names a folder it does not look into, such as another repository, with a final slash.
  if (path.endsWith('/')) return { ...file, omitted: 'folder' }
  let text: string
  try {
    const full = join(dir, path)
    const found = await lstat(full)
    // A link is shown as git stores it, by its target; it may lead out of the project.
    if (found.isSymbolicLink()) text = await readlink(full)
    else if (!found.isFile()) return { ...file, omitted: 'binary' }
    else if (found.size > MAX_UNTRACKED_BYTES) return { ...file, omitted: 'large' }
    else {
      const bytes = await readFile(full)
      if (bytes.subarray(0, 8000).includes(0)) return { ...file, omitted: 'binary' }
      text = bytes.toString('utf8')
    }
  } catch {
    // Gone or locked since git listed it.
    return file
  }
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  if (lines.length === 0) return file
  return {
    ...file,
    additions: lines.length,
    hunks: [{ context: '', lines: lines.map((line, at) => ({ kind: 'add', number: String(at + 1), text: line.replace(/\r$/, '') })) }],
  }
}

/** Keeps what is sent to the window within bounds. The counts stay. */
function withinBudget(files: ChangedFile[]): ChangedFile[] {
  let used = 0
  return files.map((file) => {
    const rows = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0)
    if (rows <= MAX_ROWS_PER_FILE && used + rows <= MAX_ROWS) {
      used += rows
      return file
    }
    return { ...file, omitted: 'large', hunks: [] }
  })
}

export async function readChanges(dir: string, env: NodeJS.ProcessEnv): Promise<Changes> {
  const program = findGit(env)
  if (!program) return { ok: false, reason: 'no-git' }
  const safe = gitEnv(env)
  try {
    const probe = runner(program, dir, safe, CONFIG)
    const inside = await probe(['rev-parse', '--is-inside-work-tree'])
    if (inside.stdout.trim() !== 'true') {
      // Judged by what is on disk, as git's messages come in the user's language.
      if (inside.code === 0 || !inRepository(dir)) return { ok: false, reason: 'not-a-repo' }
      return { ok: false, reason: 'error', message: inside.stderr.trim() }
    }
    const git = runner(program, dir, safe, [...CONFIG, ...(await filtersOff(probe))])

    // Without a first commit there is nothing to compare with but an empty tree.
    const head = await git(['rev-parse', '--verify', '-q', 'HEAD'])
    const tree = head.code === 0 ? 'HEAD' : (await git(['hash-object', '-t', 'tree', '--stdin'], '')).stdout.trim()

    const changed = await tracked(git, tree)
    const others = (await output(git, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean)
    const listed = [...changed.map((file) => ({ path: file.path, file })), ...others.map((path) => ({ path, file: null }))]
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const files: ChangedFile[] = []
    let rows = 0
    for (const { path, file } of listed.slice(0, MAX_FILES)) {
      // Once there is more than can be sent, the remaining new files are not even read.
      const next = file ?? (rows > MAX_ROWS ? unread(path) : await untracked(dir, path))
      rows += next.additions
      files.push(next)
    }
    return { ok: true, files: withinBudget(files), truncated: listed.length > MAX_FILES }
  } catch (error) {
    return { ok: false, reason: 'error', message: (error as Error).message }
  }
}

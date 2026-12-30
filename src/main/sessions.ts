/**
 * The sessions pi has saved. Reading them is pi's job; it runs in a helper process (src/helpers), which
 * keeps what it read in a cache file of Pincers' own, so the list can be shown before it has run.
 */
import { execFile } from 'node:child_process'
import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import type { SavedSession } from '../shared/protocol.ts'
import { agentDir, readJson } from './pi/trust.ts'

export interface ListOptions {
  node: string
  /** src/helpers/list-sessions.mjs */
  helper: string
  /** The dist folder of the pi library. */
  pi: string
  env: NodeJS.ProcessEnv
  cache: string
}

export interface Listed {
  sessions: SavedSession[]
  /** The folder pi keeps sessions in. */
  root: string
  stats: { files: number; bytes: number; read: number; full: boolean; loadMs: number; scanMs: number; readMs: number }
}

/** Where pi keeps sessions when that is not its default, decided the way pi decides it at startup. */
export function configuredSessionDir(env: NodeJS.ProcessEnv): string | undefined {
  const value = env.PI_CODING_AGENT_SESSION_DIR || readJson(join(agentDir(env), 'settings.json'))?.sessionDir
  return typeof value === 'string' && value ? value : undefined
}

export function listSavedSessions({ node, helper, pi, env, cache }: ListOptions): Promise<Listed> {
  const args = [helper, pi, configuredSessionDir(env) ?? '', cache]
  // A first reading of many sessions on a slow disk takes minutes; giving up would leave no list at all.
  const options = { env, cwd: homedir(), maxBuffer: 64 * 1024 * 1024, timeout: 5 * 60_000, windowsHide: true }
  return new Promise((resolve, reject) => {
    execFile(node, args, options, (error, stdout, stderr) => {
      try {
        if (error) throw new Error(stderr.trim().split('\n').at(-1) || error.message)
        resolve(JSON.parse(stdout) as Listed)
      } catch (cause) {
        reject(new Error(`Could not list sessions: ${(cause as Error).message}`))
      }
    })
  })
}

/** The list as it was last read, to show at once. It may be out of date. */
export function cachedSessions(cache: string): Pick<Listed, 'sessions' | 'root'> {
  try {
    const { root, files } = JSON.parse(readFileSync(cache, 'utf8')) as {
      root: string
      files: Record<string, { session: Omit<SavedSession, 'file'> | null }>
    }
    const sessions = Object.entries(files)
      .flatMap(([file, { session }]) => (session ? [{ file, ...session }] : []))
      .sort((a, b) => b.modified - a.modified)
    return { sessions, root }
  } catch {
    return { sessions: [], root: '' }
  }
}

/** Whether `file` is a session file under the folder pi keeps them in. */
export function isSessionFile(file: string, root: string): boolean {
  const inside = relative(root, file)
  return !!root && file.endsWith('.jsonl') && !!inside && !inside.startsWith('..') && !isAbsolute(inside)
}

const MAX_LOG = 100 * 1024

/** One line per listing, for finding out where the time of a slow one went. */
export function logListing(file: string, { files, bytes, read, full, loadMs, scanMs, readMs }: Listed['stats']): void {
  const line =
    `${new Date().toISOString()} sessions=${files} MB=${(bytes / 1e6).toFixed(1)} read=${read}${full ? ' (all)' : ''}` +
    ` load=${loadMs}ms scan=${scanMs}ms read=${readMs}ms\n`
  try {
    let size = 0
    try {
      size = statSync(file).size
    } catch {
      // Not written yet.
    }
    if (size > MAX_LOG) writeFileSync(file, line)
    else appendFileSync(file, line)
  } catch {
    // The log is only a help.
  }
}

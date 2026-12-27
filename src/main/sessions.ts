/** The sessions pi has saved. Reading them is pi's job; it runs in a helper process (src/helpers). */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SavedSession } from '../shared/protocol.ts'
import { agentDir, readJson } from './pi/trust.ts'

export interface ListOptions {
  node: string
  /** src/helpers/list-sessions.mjs */
  helper: string
  /** The entry point of the pi library. */
  pi: string
  env: NodeJS.ProcessEnv
}

/** Where pi keeps sessions when that is not its default, decided the way pi decides it at startup. */
export function configuredSessionDir(env: NodeJS.ProcessEnv): string | undefined {
  const value = env.PI_CODING_AGENT_SESSION_DIR || readJson(join(agentDir(env), 'settings.json'))?.sessionDir
  return typeof value === 'string' && value ? value : undefined
}

export function listSavedSessions({ node, helper, pi, env }: ListOptions): Promise<SavedSession[]> {
  const args = [helper, pi, configuredSessionDir(env) ?? '']
  const options = { env, cwd: homedir(), maxBuffer: 64 * 1024 * 1024, timeout: 60_000, windowsHide: true }
  return new Promise((resolve, reject) => {
    execFile(node, args, options, (error, stdout, stderr) => {
      try {
        if (error) throw new Error(stderr.trim().split('\n').at(-1) || error.message)
        resolve(JSON.parse(stdout) as SavedSession[])
      } catch (cause) {
        reject(new Error(`Could not list sessions: ${(cause as Error).message}`))
      }
    })
  })
}

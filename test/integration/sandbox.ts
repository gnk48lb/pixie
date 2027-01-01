/** A throwaway pi setup: its own config folder and project, a mock model, and the pi in node_modules. */
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PiSession } from '../../src/main/pi/session.ts'
import type { SessionEvent } from '../../src/shared/protocol.ts'
import { initialView, reduce, type View } from '../../src/shared/view.ts'
import { type MockModel, startMockModel } from '../mock-model.ts'
import { cleanEnv } from './env.ts'

export const repo = fileURLToPath(new URL('../..', import.meta.url))
export const piCli = join(repo, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js')

export const SETTINGS = JSON.stringify({ defaultProvider: 'mock', defaultModel: 'mock-model' })

export interface Recorded {
  session: PiSession
  events: SessionEvent[]
  view(): View
  /** Waits until the recorded events satisfy the check, and returns the view at that point. */
  until(check: (view: View, events: SessionEvent[]) => boolean, timeoutMs?: number): Promise<View>
  /** Waits for the next run to finish. */
  settled(): Promise<View>
}

export interface Sandbox {
  root: string
  agent: string
  project: string
  env: NodeJS.ProcessEnv
  model: MockModel
  open(args?: string[]): Promise<Recorded>
  dispose(): Promise<void>
}

export async function createSandbox(): Promise<Sandbox> {
  const root = mkdtempSync(join(tmpdir(), 'pincers-test-'))
  const agent = join(root, 'agent')
  const project = join(root, 'project')
  const home = join(root, 'home')
  // Windows resolves AppData under USERPROFILE, so the temporary home gets the folders a real one has.
  const appData = [join(home, 'AppData', 'Roaming'), join(home, 'AppData', 'Local')]
  for (const dir of [join(agent, 'extensions'), project, ...appData]) mkdirSync(dir, { recursive: true })
  const model = await startMockModel()
  writeFileSync(
    join(agent, 'models.json'),
    JSON.stringify({
      providers: {
        mock: {
          baseUrl: model.url,
          apiKey: 'dummy',
          api: 'openai-completions',
          models: [
            { id: 'mock-model', name: 'Mock Model', reasoning: true, input: ['text', 'image'] },
            { id: 'mock-mini', name: 'Mock Mini', reasoning: true, contextWindow: 64000 },
          ],
        },
      },
    }),
  )
  writeFileSync(join(agent, 'settings.json'), SETTINGS)
  // The user's own instructions, marked, so that a request can be checked for them.
  writeFileSync(join(agent, 'AGENTS.md'), 'MARK-AGENTS-FILE: the person’s standing instructions.\n')
  writeFileSync(join(agent, 'APPEND_SYSTEM.md'), 'MARK-APPEND-SYSTEM: added to every system prompt.\n')
  copyFileSync(join(repo, 'test', 'fixtures', 'extension.ts'), join(agent, 'extensions', 'fixture.ts'))

  const env = cleanEnv({ HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agent })
  const sessions: PiSession[] = []

  return {
    root,
    agent,
    project,
    env,
    model,
    async open(args = []) {
      const events: SessionEvent[] = []
      let view = initialView
      const waiting = new Set<() => void>()
      const session = new PiSession({
        launch: { node: process.execPath, cli: piCli },
        cwd: project,
        args,
        env,
        emit: (batch) => {
          for (const event of batch) view = reduce(view, event)
          events.push(...batch)
          for (const check of [...waiting]) check()
        },
      })
      sessions.push(session)
      const until: Recorded['until'] = (check, timeoutMs = 30_000) =>
        new Promise((resolve, reject) => {
          const test = () => {
            if (!check(view, events)) return false
            waiting.delete(test)
            clearTimeout(timer)
            resolve(view)
            return true
          }
          const timer = setTimeout(() => {
            waiting.delete(test)
            const exit = events.find((event) => event.type === 'exit')
            reject(new Error(`Timed out. ${exit ? JSON.stringify(exit) : JSON.stringify(events.slice(-5))}`))
          }, timeoutMs)
          waiting.add(test)
          test()
        })
      let runs = 0
      await session.start()
      return {
        session,
        events,
        view: () => view,
        until,
        settled: () => {
          const wanted = ++runs
          return until((_view, all) => all.filter((event) => event.type === 'run-end').length >= wanted)
        },
      }
    },
    async dispose() {
      await Promise.all(sessions.map((session) => session.close()))
      await model.close()
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 5 })
      } catch {
        // Windows can hold files of an exiting process a little longer; a leftover temp folder is harmless.
      }
    },
  }
}

/** Every file under a folder, by relative path with forward slashes, with its content. */
export function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>()
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        files.set(`${relative(dir, path).replaceAll('\\', '/')}/`, '')
        walk(path)
      } else files.set(relative(dir, path).replaceAll('\\', '/'), readFileSync(path, 'base64'))
    }
  }
  walk(dir)
  return files
}

/** What differs between two snapshots, as `added`, `changed` and `removed` paths. */
export function changes(before: Map<string, string>, after: Map<string, string>) {
  return {
    added: [...after.keys()].filter((path) => !before.has(path)).sort(),
    changed: [...after.keys()].filter((path) => before.has(path) && before.get(path) !== after.get(path)).sort(),
    removed: [...before.keys()].filter((path) => !after.has(path)).sort(),
  }
}

/**
 * The models a session can be named with: those of a pi without extensions, as the one that names is.
 * Nothing here touches Electron.
 */
import { mkdirSync } from 'node:fs'
import type { ModelOption } from '../shared/protocol.ts'
import { type Launch, PiProcess } from './pi/process.ts'

interface Listed {
  provider: string
  id: string
  name?: string
  contextWindow: number
}

/** Only these fields: pi's model records also carry endpoints and headers. */
export function modelOptions(models: Listed[]): ModelOption[] {
  return models.map(({ provider, id, name, contextWindow }) => ({ provider, id, name: name ?? id, contextWindow }))
}

export interface ListOptions {
  launch: Launch
  env: NodeJS.ProcessEnv
  /** A folder of Pincers' own, as for naming. */
  cwd: string
  timeoutMs?: number
}

export async function listModels({ launch, env, cwd, timeoutMs = 30_000 }: ListOptions): Promise<ModelOption[]> {
  mkdirSync(cwd, { recursive: true })
  let said = ''
  const pi = new PiProcess({
    launch,
    env,
    cwd,
    args: ['--no-session', '--no-extensions', '--no-tools', '--no-context-files', '--no-skills', '--no-prompt-templates', '--no-approve'],
    onEvent: () => {},
    onExit: (_code, stderr) => (said = stderr),
  })
  const timer = setTimeout(() => pi.kill(), timeoutMs)
  try {
    const { models } = await pi.request<{ models: Listed[] }>({ type: 'get_available_models' })
    return modelOptions(models)
  } catch (error) {
    throw new Error(said.split('\n').at(-1) || (error as Error).message)
  } finally {
    clearTimeout(timer)
    await pi.close()
  }
}

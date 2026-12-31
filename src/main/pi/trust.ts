/**
 * Read-only answer to "would pi have to ask about this folder?". In RPC mode pi never asks, so Pincers
 * asks instead. It mirrors pi's trust-manager by reading the same files directly: pi's own store takes
 * a lock and creates directories while reading. An integration test compares this with pi's code.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const PROJECT_RESOURCES = [
  'settings.json',
  'mcp.json',
  'extensions',
  'skills',
  'prompts',
  'themes',
  'SYSTEM.md',
  'APPEND_SYSTEM.md',
]

export function agentDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.PI_CODING_AGENT_DIR
  if (!configured) return join(homedir(), '.pi', 'agent')
  return resolve(configured.replace(/^~(?=$|[\\/])/, homedir()))
}

function canonical(path: string): string {
  try {
    return realpathSync(resolve(path))
  } catch {
    return resolve(path)
  }
}

/** Whether `path` is `folder` or lies in it, links followed. */
export function isWithin(folder: string, path: string): boolean {
  const inside = relative(pathKey(canonical(folder)), pathKey(canonical(path)))
  return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

/** Windows paths are case-insensitive. */
export function pathKey(path: string): string {
  const full = resolve(path)
  return process.platform === 'win32' ? full.toLowerCase() : full
}

function ancestors(path: string): string[] {
  const list = [path]
  for (let current = path; dirname(current) !== current; current = dirname(current)) list.push(dirname(current))
  return list
}

/** Whether the folder has anything that pi loads only from a trusted project. */
export function hasProjectResources(cwd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const dir = canonical(cwd)
  if (PROJECT_RESOURCES.some((entry) => existsSync(join(dir, '.pi', entry)))) return true
  const userSkills = pathKey(join(canonical(env.HOME || homedir()), '.agents', 'skills'))
  return ancestors(dir).some((folder) => {
    const skills = join(folder, '.agents', 'skills')
    return pathKey(skills) !== userSkills && existsSync(skills)
  })
}

export function readJson(path: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** pi's saved decision for the folder or its nearest decided ancestor. */
export function savedDecision(cwd: string, dir: string = agentDir()): boolean | null {
  const data = readJson(join(dir, 'trust.json'))
  if (!data) return null
  const entries = Object.entries(data).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')
  for (const folder of ancestors(canonical(cwd))) {
    const found = entries.find(([key]) => pathKey(key) === pathKey(folder))
    if (found) return found[1]
  }
  return null
}

export function needsTrustQuestion(cwd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!hasProjectResources(cwd, env)) return false
  const dir = agentDir(env)
  if (savedDecision(cwd, dir) !== null) return false
  const fallback = readJson(join(dir, 'settings.json'))?.defaultProjectTrust
  return fallback !== 'always' && fallback !== 'never'
}

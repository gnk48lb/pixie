import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

/**
 * The full path of a program on PATH. Only absolute entries count: Windows would otherwise look in the
 * current folder first, which is the project, where anyone's `git.exe` could be lying.
 */
export function findOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  const key = Object.keys(env).find((each) => each.toUpperCase() === 'PATH')
  const file = process.platform === 'win32' ? `${name}.exe` : name
  for (const entry of (key ? (env[key] ?? '') : '').split(delimiter)) {
    const dir = entry.replace(/^"(.*)"$/, '$1')
    if (!isAbsolute(dir)) continue
    const full = join(dir, file)
    if (existsSync(full)) return full
  }
  return null
}

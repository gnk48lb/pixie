/** A saved session as a Markdown file: what the person and the assistant said, and nothing else. */
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Said {
  role: 'user' | 'assistant'
  text: string
  /** Pictures that came with the message. The file does not carry them. */
  images: number
}

export interface ReadOptions {
  node: string
  /** src/helpers/read-session.mjs */
  helper: string
  /** The dist folder of the pi library. */
  pi: string
  env: NodeJS.ProcessEnv
  /** The session file. */
  file: string
}

/** Reads the current branch of a session with pi's own code, in a process of its own. */
export function readSaid({ node, helper, pi, env, file }: ReadOptions): Promise<Said[]> {
  const options = { env, cwd: homedir(), maxBuffer: 64 * 1024 * 1024, timeout: 60_000, windowsHide: true }
  return new Promise((resolve, reject) => {
    execFile(node, [helper, pi, file], options, (error, stdout, stderr) => {
      try {
        // Node prints the stack after the message.
        if (error) throw new Error(/^\w*Error: (.+)$/m.exec(stderr)?.[1] ?? error.message)
        resolve(JSON.parse(stdout) as Said[])
      } catch (cause) {
        reject(cause as Error)
      }
    })
  })
}

export function markdownOf(title: string, said: Said[]): string {
  const sections: { role: Said['role']; parts: string[] }[] = []
  for (const { role, text, images } of said) {
    const pictures = images === 0 ? '' : images === 1 ? '*[image]*' : `*[${images} images]*`
    const body = [text.trim(), pictures].filter(Boolean).join('\n\n')
    if (!body) continue
    const last = sections.at(-1)
    // The assistant answers in several messages when it uses tools in between; that is one answer.
    if (role === 'assistant' && last?.role === 'assistant') last.parts.push(body)
    else sections.push({ role, parts: [body] })
  }
  const heading = { user: 'User', assistant: 'Assistant' }
  const blocks = sections.map(({ role, parts }) => `## ${heading[role]}\n\n${parts.join('\n\n')}`)
  return `${[`# ${title}`, ...blocks].join('\n\n')}\n`
}

/** `2026-12-30-title.md`, by the local day of `at`, with what a Windows file name cannot hold taken out. */
export function exportName(title: string, at: number): string {
  const day = new Date(at)
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  // Cut by characters, not by UTF-16 units, so that no emoji is left in halves. A name must not end
  // in a dot or a space.
  const name = Array.from(title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, 80)
    .join('')
    .replace(/[. ]+$/, '')
  return `${date}-${name || 'session'}.md`
}

/** Writes a new file, never over one that is there: an earlier export may have been edited since. */
export async function writeNew(dir: string, name: string, content: string): Promise<string> {
  await mkdir(dir, { recursive: true })
  for (let copy = 1; ; copy++) {
    // Numbered like a browser's downloads.
    const path = join(dir, copy === 1 ? name : name.replace(/\.md$/, ` (${copy}).md`))
    try {
      await writeFile(path, content, { flag: 'wx' })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || copy >= 1000) throw error
    }
  }
}

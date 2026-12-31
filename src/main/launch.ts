/** Which Node and which pi to run. */
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { Launch } from './pi/process.ts'

// pi is unpacked next to app.asar because the Node that runs it cannot read inside the archive.
function piRoot(): string {
  const root = app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked')
  return join(root, 'node_modules', '@earendil-works', 'pi-coding-agent')
}

export function launch(): Launch {
  const node = app.isPackaged
    ? join(process.resourcesPath, 'node', process.platform === 'win32' ? 'node.exe' : 'node')
    : (process.env.PINCERS_NODE ?? 'node')
  return { node, cli: join(piRoot(), 'dist', 'bundle', 'cli.js') }
}

/** The folder with the `pi` command the built-in terminal offers. */
export function shimDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'src', 'shim')
}

/** One of the scripts that read sessions, from src/helpers, and the pi library it reads them with. */
export function sessionHelper(name: 'list-sessions' | 'read-session'): { helper: string; pi: string } {
  const helper = app.isPackaged
    ? join(process.resourcesPath, `${name}.mjs`)
    : join(app.getAppPath(), 'src', 'helpers', `${name}.mjs`)
  return { helper, pi: join(piRoot(), 'dist') }
}

export function piVersion(): string {
  const manifest = JSON.parse(readFileSync(join(piRoot(), 'package.json'), 'utf8')) as { version: string }
  return manifest.version
}

let usableNode = ''

/** Fails with a message the user can act on when the Node that would run pi is missing or too old. */
export function checkNode(node: string): Promise<void> {
  // Asked once. A process for it before every session would keep the one on screen there for longer, and
  // whatever was typed meanwhile would go to it.
  if (node === usableNode) return Promise.resolve()
  return new Promise((resolve, reject) => {
    execFile(node, ['--version'], { windowsHide: true }, (error, stdout) => {
      const match = /^v(\d+)\.(\d+)/.exec(stdout?.trim() ?? '')
      if (error || !match) return reject(new Error(`Could not run Node (${node}).`))
      const [major, minor] = [Number(match[1]), Number(match[2])]
      if (major < 22 || (major === 22 && minor < 19)) {
        return reject(new Error(`pi needs Node 22.19 or newer, found ${stdout.trim()}.`))
      }
      usableNode = node
      resolve()
    })
  })
}

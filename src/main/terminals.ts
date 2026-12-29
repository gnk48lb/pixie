/** The built-in terminal: one shell per project folder, kept until Pincers closes. */
import { release } from 'node:os'
import { delimiter, join } from 'node:path'
import { type IPty, spawn } from 'node-pty'
import type { OpenedTerminal } from '../shared/protocol.ts'
import type { Launch } from './pi/process.ts'
import { pathKey } from './pi/trust.ts'
import { findOnPath } from './which.ts'

export interface TerminalOptions {
  launch: () => Launch
  /** The folder holding the `pi` command for the terminal. */
  shimDir: () => string
  env: () => NodeJS.ProcessEnv
  output: (id: string, data: string) => void
  exit: (id: string, code: number) => void
}

interface Shell {
  pty: IPty
  pending: string
  timer: NodeJS.Timeout | null
  exited: Promise<void>
}

/** PowerShell 7 when installed, else the one that comes with Windows; elsewhere the user's shell. */
export function defaultShell(env: NodeJS.ProcessEnv, platform = process.platform): { file: string; args: string[] } {
  if (platform !== 'win32') return { file: env.SHELL || '/bin/bash', args: [] }
  const builtIn = join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return { file: findOnPath('pwsh', env) ?? builtIn, args: ['-NoLogo'] }
}

/** The user's environment, with Pincers' pi at the end of PATH: one they installed themselves still wins. */
export function terminalEnv(env: NodeJS.ProcessEnv, { node, cli }: Launch, shimDir: string): NodeJS.ProcessEnv {
  const path = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'
  return {
    ...env,
    [path]: env[path] ? `${env[path]}${delimiter}${shimDir}` : shimDir,
    PINCERS_NODE_EXE: node,
    PINCERS_PI_CLI: cli,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
  }
}

export class Terminals {
  private shells = new Map<string, Shell>()

  constructor(private options: TerminalOptions) {}

  /** The shell of `dir`, started when there is none. */
  open(dir: string, cols: number, rows: number): OpenedTerminal {
    const id = pathKey(dir)
    const opened = (started: boolean): OpenedTerminal => ({
      id,
      started,
      ...(process.platform === 'win32' && { conptyBuild: Number(release().split('.')[2]) }),
    })
    if (this.shells.has(id)) {
      this.resize(id, cols, rows)
      return opened(false)
    }
    const env = this.options.env()
    const { file, args } = defaultShell(env)
    const pty = spawn(file, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: dir,
      env: terminalEnv(env, this.options.launch(), this.options.shimDir()),
    })
    let finished = () => {}
    const exited = new Promise<void>((resolve) => (finished = resolve))
    const shell: Shell = { pty, pending: '', timer: null, exited }
    this.shells.set(id, shell)
    // Output comes in many small pieces; they are passed on together.
    pty.onData((data) => {
      shell.pending += data
      shell.timer ??= setTimeout(() => this.flush(id, shell), 8)
    })
    pty.onExit(({ exitCode }) => {
      finished()
      if (this.shells.get(id) !== shell) return
      this.flush(id, shell)
      this.shells.delete(id)
      this.options.exit(id, exitCode)
    })
    return opened(true)
  }

  write(id: string, data: string): void {
    this.shells.get(id)?.pty.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.shells.get(id)?.pty.resize(cols, rows)
    } catch {
      // The shell has just exited.
    }
  }

  async closeAll(): Promise<void> {
    const shells = [...this.shells.values()]
    this.shells.clear()
    for (const shell of shells) {
      if (shell.timer) clearTimeout(shell.timer)
      try {
        shell.pty.kill()
      } catch {
        // It has just exited.
      }
    }
    // Give the kill time to reach what the shells run, but never hold up quitting for long.
    const timeout = new Promise((resolve) => setTimeout(resolve, 2000).unref())
    await Promise.race([Promise.all(shells.map((shell) => shell.exited)), timeout])
  }

  private flush(id: string, shell: Shell): void {
    if (shell.timer) clearTimeout(shell.timer)
    shell.timer = null
    if (shell.pending) this.options.output(id, shell.pending)
    shell.pending = ''
  }
}

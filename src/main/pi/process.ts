/** One `pi --mode rpc` child: JSONL framing, command/response matching and shutdown. */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import type { RpcCommand } from '@earendil-works/pi-coding-agent'
import { createLineSplitter } from './jsonl.ts'
import type { PiEvent } from './translate.ts'

export interface Launch {
  /** The Node binary that runs pi. */
  node: string
  /** pi's CLI script. */
  cli: string
}

export interface PiProcessOptions {
  launch: Launch
  cwd: string
  args: string[]
  env: NodeJS.ProcessEnv
  onEvent: (event: PiEvent) => void
  /** Called once, also when the process could not be started. */
  onExit: (code: number | null, stderr: string) => void
}

const STDERR_TAIL = 8000

interface Pending {
  resolve: (data: unknown) => void
  reject: (error: Error) => void
}

export class PiProcess {
  private child: ChildProcessWithoutNullStreams
  private pending = new Map<string, Pending>()
  private nextId = 1
  private stderr = ''
  private ended = false
  private exit: Promise<void>

  constructor(private options: PiProcessOptions) {
    const { launch, cwd, args, env } = options
    this.child = spawn(launch.node, [launch.cli, '--mode', 'rpc', ...args], {
      cwd,
      env,
      stdio: 'pipe',
      windowsHide: true,
    })
    const stdout = createLineSplitter((line) => this.handleLine(line))
    this.child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', (text: string) => {
      this.stderr = (this.stderr + text).slice(-STDERR_TAIL)
    })
    // Writing to a process that just died raises EPIPE; the exit handler reports it.
    this.child.stdin.on('error', () => {})
    this.exit = new Promise((resolve) => {
      const done = (code: number | null) => {
        if (this.ended) return
        this.ended = true
        stdout.end()
        const error = new Error(`pi exited (${code ?? 'signal'})`)
        for (const pending of this.pending.values()) pending.reject(error)
        this.pending.clear()
        options.onExit(code, this.stderr.trim())
        resolve()
      }
      // 'close' comes after stderr is drained; 'error' alone means it never started.
      this.child.on('close', done)
      this.child.on('error', (error) => {
        this.stderr = (this.stderr + error.message).slice(-STDERR_TAIL)
        if (this.child.pid === undefined) done(null)
      })
    })
  }

  get exited(): boolean {
    return this.ended
  }

  /** Sends a command and resolves with the response's `data`. */
  request<T = unknown>(command: RpcCommand): Promise<T> {
    if (this.ended) return Promise.reject(new Error('pi is not running'))
    const id = `pincers-${this.nextId++}`
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (data: unknown) => void, reject })
      this.write({ ...command, id })
    })
  }

  write(record: unknown): void {
    if (!this.ended && this.child.stdin.writable) this.child.stdin.write(`${JSON.stringify(record)}\n`)
  }

  /** Asks pi to shut down by closing stdin, and kills the process tree if it does not. */
  async close(timeoutMs = 5000): Promise<void> {
    if (this.ended) return
    this.child.stdin.end()
    const timer = setTimeout(() => this.kill(), timeoutMs)
    await this.exit
    clearTimeout(timer)
  }

  kill(): void {
    if (this.ended || this.child.pid === undefined) return
    if (process.platform === 'win32') {
      // Only the tree kill also ends the commands pi is running.
      spawn('taskkill', ['/pid', String(this.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      this.child.kill('SIGKILL')
    }
  }

  private handleLine(line: string): void {
    let record: { type?: string; id?: string; success?: boolean; data?: unknown; error?: string }
    try {
      record = JSON.parse(line)
    } catch {
      return
    }
    if (record.type === 'response') {
      const pending = record.id === undefined ? undefined : this.pending.get(record.id)
      if (!pending) return
      this.pending.delete(record.id!)
      if (record.success) pending.resolve(record.data)
      else pending.reject(new Error(record.error ?? 'pi rejected the command'))
      return
    }
    this.options.onEvent(record as PiEvent)
  }
}

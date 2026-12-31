/**
 * The open sessions, one pi process each, so looking at one never interrupts another. A process that
 * nothing is happening in is put to sleep, and started again on the same session file when needed.
 */
import { existsSync } from 'node:fs'
import type { ModelRef } from './naming.ts'
import type {
  DialogAnswer,
  ImageAttachment,
  ModelOption,
  SendMode,
  SessionEvent,
  SlashCommand,
} from '../shared/protocol.ts'
import type { Launch } from './pi/process.ts'
import { PiSession } from './pi/session.ts'
import { pathKey } from './pi/trust.ts'

export interface HubOptions {
  launch: () => Launch
  env: () => NodeJS.ProcessEnv
  emit: (session: string, events: SessionEvent[]) => void
  /** Makes up a title from a new session's first message, or rejects with why there is none. */
  title?: (message: string, model: ModelRef) => Promise<string>
  /** Told why a session was left without a title. */
  log?: (line: string) => void
  /** How long a process may sit unused before it is put to sleep. */
  idleMs?: number
  /** How many unused processes are kept at most. */
  maxIdle?: number
}

interface Open {
  id: string
  dir: string
  trustArgs: string[]
  /** The session file pi last reported. It is on disk once the session has an answer in it. */
  file: string | null
  process: PiSession | null
  /** Settles once the process has answered and any history is replayed. */
  ready: Promise<void>
  starting: boolean
  /** Requests on their way to the process. */
  pending: number
  /** Something was said, so without a saved file the process holds context that would be lost. */
  prompted: boolean
  usedAt: number
}

const IDLE_MS = 10 * 60_000
const MAX_IDLE = 3
const SWEEP_MS = 30_000

export class SessionHub {
  private sessions = new Map<string, Open>()
  private closing = new Set<Promise<void>>()
  private active: string | null = null
  private nextId = 1

  constructor(private options: HubOptions) {
    setInterval(() => this.sweep(), SWEEP_MS).unref()
  }

  /** How many sessions have a run or a compaction under way. */
  get busy(): number {
    return [...this.sessions.values()].filter((open) => open.process?.busy).length
  }

  /** How many pi processes are running. */
  get processes(): number {
    return [...this.sessions.values()].filter((open) => open.process).length
  }

  /** Opens a session in a folder: a new one, or the saved one in `resume`. */
  open(dir: string, trustArgs: string[], resume?: string): string {
    const open: Open = {
      id: `s${this.nextId++}`,
      dir,
      trustArgs,
      file: resume ?? null,
      process: null,
      ready: Promise.resolve(),
      starting: false,
      pending: 0,
      prompted: resume !== undefined,
      usedAt: Date.now(),
    }
    this.sessions.set(open.id, open)
    this.options.emit(open.id, [{ type: 'project', dir, file: resume }])
    this.start(open, resume)
    return open.id
  }

  /** The folder a session works in. */
  dirOf(id: string): string {
    return this.get(id).dir
  }

  /** The session the window shows. */
  get onScreen(): string | null {
    return this.active
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  /** The open session that has this file. */
  find(file: string): { session: string; dir: string } | null {
    const key = pathKey(file)
    const open = [...this.sessions.values()].find((each) => each.file !== null && pathKey(each.file) === key)
    return open ? { session: open.id, dir: open.dir } : null
  }

  /** The session on screen is never put to sleep. */
  activate(id: string | null): void {
    for (const key of [this.active, id]) {
      const open = key ? this.sessions.get(key) : undefined
      if (open) open.usedAt = Date.now()
    }
    this.active = id
    this.sweep()
  }

  async send(id: string, text: string, images: ImageAttachment[], mode: SendMode): Promise<void> {
    await this.use(id, (session) => {
      this.get(id).prompted = true
      return session.send(text, images, mode)
    })
  }

  // With no process there is no run, no queue and no dialog, so these have nothing to do.
  async stop(id: string): Promise<string[]> {
    return (await this.get(id).process?.stop()) ?? []
  }

  async clearQueue(id: string): Promise<string[]> {
    return (await this.get(id).process?.clearQueue()) ?? []
  }

  answerDialog(id: string, dialog: string, answer: DialogAnswer): void {
    this.get(id).process?.answerDialog(dialog, answer)
  }

  commands(id: string): Promise<SlashCommand[]> {
    return this.use(id, (session) => session.commands())
  }

  models(id: string): Promise<{ models: ModelOption[]; levels: string[] }> {
    return this.use(id, (session) => session.models())
  }

  setModel(id: string, provider: string, modelId: string): Promise<void> {
    return this.use(id, (session) => session.setModel(provider, modelId))
  }

  setThinkingLevel(id: string, level: string): Promise<void> {
    return this.use(id, (session) => session.setThinkingLevel(level))
  }

  /** Starts pi again after it stopped, replaying what was saved. */
  async restart(id: string): Promise<void> {
    const open = this.get(id)
    await this.drop(open)
    const file = saved(open)
    this.options.emit(id, [
      { type: 'clear', scope: 'all' },
      { type: 'project', dir: open.dir, file },
    ])
    this.start(open, file)
  }

  /** Puts processes that nothing is happening in to sleep. */
  sweep(now = Date.now()): void {
    const { idleMs = IDLE_MS, maxIdle = MAX_IDLE } = this.options
    const unused = [...this.sessions.values()]
      .filter(({ id, process, starting, pending }) => id !== this.active && process && !starting && !pending)
      .filter(({ process }) => !process!.busy && !process!.waiting && !process!.exited)
      // Without its file, a session that was spoken to could not come back as it was.
      .filter((open) => !open.prompted || saved(open) !== undefined)
      .sort((a, b) => b.usedAt - a.usedAt)
    unused.forEach((open, at) => {
      if (at >= maxIdle || now - open.usedAt >= idleMs) void this.drop(open)
    })
  }

  /**
   * Closes the sessions that have this file, so that it can be deleted, and says which they were.
   * One that is at work is not closed: the person has to stop it first.
   */
  async forget(file: string): Promise<string[]> {
    const key = pathKey(file)
    const open = [...this.sessions.values()].filter((each) => each.file !== null && pathKey(each.file) === key)
    if (open.some(({ process, pending }) => pending > 0 || process?.busy || process?.waiting)) {
      throw new Error('This session is still working. Stop it first.')
    }
    for (const each of open) {
      this.sessions.delete(each.id)
      if (this.active === each.id) this.active = null
    }
    await Promise.all(open.map((each) => this.drop(each)))
    return open.map((each) => each.id)
  }

  async closeAll(): Promise<void> {
    for (const open of this.sessions.values()) void this.drop(open)
    this.sessions.clear()
    this.active = null
    await Promise.all(this.closing)
  }

  private get(id: string): Open {
    const open = this.sessions.get(id)
    if (!open) throw new Error('Unknown session')
    return open
  }

  /** Runs a request against the session's process, waking it if it is asleep. */
  private async use<T>(id: string, request: (session: PiSession) => Promise<T>): Promise<T> {
    const open = this.get(id)
    if (!open.process) {
      this.options.emit(id, [{ type: 'wake' }])
      // The conversation is still on screen, so nothing is replayed.
      this.start(open, saved(open), false)
    }
    const process = open.process!
    open.pending++
    try {
      await open.ready
      return await request(process)
    } finally {
      open.pending--
      open.usedAt = Date.now()
    }
  }

  private start(open: Open, resume: string | undefined, replay = resume !== undefined): void {
    const process: PiSession = new PiSession({
      launch: this.options.launch(),
      cwd: open.dir,
      args: resume ? [...open.trustArgs, '--session', resume] : open.trustArgs,
      env: this.options.env(),
      fresh: resume === undefined,
      firstMessage: (text) => void this.giveTitle(open, process, text),
      emit: (events) => {
        if (open.process !== process) return
        for (const event of events) {
          if (event.type === 'info') open.file = event.info.sessionFile
          else if (event.type === 'run-end') open.usedAt = Date.now()
        }
        this.options.emit(open.id, events)
      },
    })
    open.process = process
    open.starting = true
    if (replay) this.options.emit(open.id, [{ type: 'loading', loading: true }])
    open.ready = (async () => {
      try {
        await process.start()
        if (replay) await process.loadHistory()
      } catch {
        // pi exited. The exit event carries its error output and the UI offers a restart.
      }
      if (open.process !== process) return
      open.starting = false
      if (replay) this.options.emit(open.id, [{ type: 'loading', loading: false }])
    })()
  }

  /**
   * Names a new session after its first message. Nothing waits for this and the session does not count as
   * busy with it; when it comes to nothing, the session keeps being known by the message.
   */
  private async giveTitle(open: Open, process: PiSession, message: string): Promise<void> {
    const { title, log } = this.options
    // Pictures alone give nothing to go by.
    if (!title || !message.trim()) return
    try {
      const { id, name, model } = await process.conversation()
      if (name !== null || !model) return
      const made = await title(message, model)
      // Meanwhile the session can have been deleted or closed, or its process put to sleep.
      if (open.process !== process) throw new Error('its process had been closed')
      if (!(await process.nameConversation(id, made))) throw new Error('it had moved on or been named')
    } catch (error) {
      log?.(`no title for a session: ${(error as Error).message}`)
    }
  }

  private drop(open: Open): Promise<void> {
    const process = open.process
    open.process = null
    open.starting = false
    if (!process) return Promise.resolve()
    const closed: Promise<void> = process.close().finally(() => this.closing.delete(closed))
    this.closing.add(closed)
    return closed
  }
}

/** The session file, if there is one to resume from. */
function saved(open: Open): string | undefined {
  return open.file && existsSync(open.file) ? open.file : undefined
}

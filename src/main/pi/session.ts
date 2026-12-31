/**
 * A pi session as the rest of Pincers sees it. It offers one method per thing the UI can do, so nothing
 * above this file can send pi an arbitrary command.
 */
import type { RpcCommand, RpcSessionState, SessionEntry } from '@earendil-works/pi-coding-agent'
import type {
  Dialog,
  DialogAnswer,
  ImageAttachment,
  ModelOption,
  SendMode,
  SessionEvent,
  SessionInfo,
  SlashCommand,
} from '../../shared/protocol.ts'
import { branchOf, historyEvents } from './history.ts'
import { type Launch, PiProcess } from './process.ts'
import { type PiEvent, translate } from './translate.ts'

export interface PiSessionOptions {
  launch: Launch
  cwd: string
  args: string[]
  env: NodeJS.ProcessEnv
  emit: (events: SessionEvent[]) => void
  /** The session is a new one, so that the first message given to the model in it is reported. */
  fresh?: boolean
  firstMessage?: (text: string) => void
}

type Level = Extract<RpcCommand, { type: 'set_thinking_level' }>['level']

interface Stats {
  cost: number
  tokens?: { input: number; output: number }
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null }
}

export class PiSession {
  /** The session file pi reports, used to resume after a crash. */
  sessionFile: string | null = null
  private process: PiProcess
  private dialogs = new Map<string, Dialog>()
  private timers = new Set<NodeJS.Timeout>()
  private closed = false
  private running = false
  private compacting = false
  /** Nothing has been said to the model in the conversation pi is on. */
  private fresh: boolean

  constructor(private options: PiSessionOptions) {
    this.fresh = options.fresh ?? false
    this.process = new PiProcess({
      ...options,
      onEvent: (event) => this.handle(event),
      onExit: (code, stderr) => {
        this.clearTimers()
        this.dialogs.clear()
        this.running = this.compacting = false
        if (!this.closed) options.emit([{ type: 'exit', code, stderr }])
      },
    })
  }

  /** A run or a compaction is under way, which closing or replacing the session would cut short. */
  get busy(): boolean {
    return this.running || this.compacting
  }

  /** An extension is waiting for an answer. */
  get waiting(): boolean {
    return this.dialogs.size > 0
  }

  get exited(): boolean {
    return this.process.exited
  }

  /** Resolves once pi answers, which means it has loaded its settings and extensions. */
  async start(): Promise<void> {
    await this.refreshInfo()
  }

  /** The whole current branch. `get_messages` would leave out what compaction dropped. */
  async loadHistory(): Promise<SessionEvent[]> {
    const { entries, leafId } = await this.request<{ entries: SessionEntry[]; leafId: string | null }>({
      type: 'get_entries',
    })
    const events = historyEvents(branchOf(entries, leafId))
    this.emit(events)
    return events
  }

  async send(text: string, images: ImageAttachment[], mode: SendMode): Promise<void> {
    // `prompt` with a streaming behavior covers both cases: it starts a run when idle and queues during
    // one, so a run ending between keypress and delivery cannot strand the message.
    const { disposition } = await this.request<{ disposition: string }>({
      type: 'prompt',
      message: text,
      images: images.length > 0 ? images.map((image) => ({ type: 'image' as const, ...image })) : undefined,
      streamingBehavior: mode,
    })
    if (disposition !== 'handled') {
      if (this.fresh) {
        this.fresh = false
        this.options.firstMessage?.(text)
      }
      return
    }
    const before = this.sessionFile
    await this.refreshInfo()
    // An extension command can move pi to another session: a new one, a fork, an older one.
    if (!before || this.sessionFile === before) return
    this.emit([{ type: 'clear', scope: 'conversation' }, { type: 'loading', loading: true }])
    const history = await this.loadHistory()
    // A conversation the command just started is as new as the session was.
    this.fresh = !history.some((event) => event.type === 'user')
    this.emit([{ type: 'loading', loading: false }])
  }

  /** The conversation pi is on: its id, its name if it has one, and the model that answers in it. */
  async conversation(): Promise<{ id: string; name: string | null; model: { provider: string; id: string } | null }> {
    const { sessionId, sessionName, model } = await this.request<RpcSessionState>({ type: 'get_state' })
    return {
      id: sessionId,
      name: sessionName ?? null,
      model: model ? { provider: model.provider, id: model.id } : null,
    }
  }

  /** Names that conversation, unless pi has moved to another one or it was named meanwhile. */
  async nameConversation(id: string, name: string): Promise<boolean> {
    const now = await this.conversation()
    if (now.id !== id || now.name !== null) return false
    await this.request({ type: 'set_session_name', name })
    return true
  }

  async clearQueue(): Promise<string[]> {
    const { steering, followUp } = await this.request<{ steering: string[]; followUp: string[] }>({
      type: 'clear_queue',
    })
    return [...steering, ...followUp]
  }

  async stop(): Promise<string[]> {
    // Said first: refusing a dialog can be enough to end the run.
    this.emit([{ type: 'stopping' }])
    // An extension waiting on a dialog would keep the run alive; stopping refuses it.
    for (const id of [...this.dialogs.keys()]) this.answerDialog(id, { cancelled: true })
    const dropped = await this.clearQueue()
    await this.request({ type: 'abort' })
    return dropped
  }

  answerDialog(id: string, answer: DialogAnswer): void {
    const dialog = this.dialogs.get(id)
    if (!dialog || !fits(dialog, answer)) return
    this.dialogs.delete(id)
    this.process.write({ type: 'extension_ui_response', id, ...answer })
    this.emit([{ type: 'dialog-gone', id }])
  }

  async commands(): Promise<SlashCommand[]> {
    const { commands } = await this.request<{ commands: SlashCommand[] }>({ type: 'get_commands' })
    return commands.map(({ name, description, source }) => ({ name, description: description ?? '', source }))
  }

  async models(): Promise<{ models: ModelOption[]; levels: string[] }> {
    const { models } = await this.request<{ models: NonNullable<RpcSessionState['model']>[] }>({
      type: 'get_available_models',
    })
    const { levels } = await this.request<{ levels: string[] }>({ type: 'get_available_thinking_levels' })
    // Only these fields: pi's model records also carry endpoints and headers.
    return {
      models: models.map(({ provider, id, name, contextWindow }) => ({ provider, id, name: name ?? id, contextWindow })),
      levels,
    }
  }

  /** For this session only: pi records it in the session file and leaves its settings alone. */
  async setModel(provider: string, modelId: string): Promise<void> {
    await this.request({ type: 'set_model', provider, modelId })
    await this.refreshInfo()
  }

  async setThinkingLevel(level: string): Promise<void> {
    await this.request({ type: 'set_thinking_level', level: level as Level })
    await this.refreshInfo()
  }

  async refreshInfo(): Promise<void> {
    const state = await this.request<RpcSessionState>({ type: 'get_state' })
    const stats = await this.request<Stats>({ type: 'get_session_stats' })
    this.sessionFile = state.sessionFile ?? null
    this.emit([{ type: 'info', info: infoOf(state, stats) }])
  }

  async close(): Promise<void> {
    this.closed = true
    this.clearTimers()
    await this.process.close()
  }

  private request<T>(command: RpcCommand): Promise<T> {
    return this.process.request<T>(command)
  }

  private emit(events: SessionEvent[]): void {
    if (!this.closed && events.length > 0) this.options.emit(events)
  }

  private handle(record: PiEvent): void {
    const events = translate(record)
    for (const event of events) {
      if (event.type === 'dialog') this.track(event.dialog)
      else if (event.type === 'run-start') this.running = true
      else if (event.type === 'run-end') this.running = false
      else if (event.type === 'compaction') this.compacting = event.phase === 'start'
    }
    this.emit(events)
    const changed =
      record.type === 'agent_settled' ||
      record.type === 'thinking_level_changed' ||
      record.type === 'session_info_changed'
    // A failure here means pi is exiting, which is reported on its own.
    if (changed && !this.closed) this.refreshInfo().catch(() => {})
  }

  private track(dialog: Dialog): void {
    this.dialogs.set(dialog.id, dialog)
    if (dialog.method === 'editor' || !dialog.timeoutMs) return
    // pi answers a timed-out dialog itself; this only takes it off the screen.
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      if (this.dialogs.delete(dialog.id)) this.emit([{ type: 'dialog-gone', id: dialog.id }])
    }, dialog.timeoutMs)
    this.timers.add(timer)
  }

  private clearTimers(): void {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
  }
}

/** Only an answer of the right kind, and for a choice only an offered one, goes back to the extension. */
function fits(dialog: Dialog, answer: DialogAnswer): boolean {
  if ('cancelled' in answer) return answer.cancelled === true
  if (dialog.method === 'confirm') return 'confirmed' in answer && typeof answer.confirmed === 'boolean'
  if (!('value' in answer) || typeof answer.value !== 'string') return false
  return dialog.method !== 'select' || dialog.options.some((option) => option.value === answer.value)
}

function infoOf(state: RpcSessionState, stats: Stats): SessionInfo {
  const model = state.model
  const usage = stats.contextUsage
  return {
    model: model
      ? {
          provider: model.provider,
          id: model.id,
          name: model.name ?? model.id,
          imageInput: model.input.includes('image'),
        }
      : null,
    thinkingLevel: model?.reasoning ? state.thinkingLevel : null,
    sessionName: state.sessionName ?? null,
    sessionFile: state.sessionFile ?? null,
    context: usage ? { tokens: usage.tokens, window: usage.contextWindow, percent: usage.percent } : null,
    costUsd: typeof stats.cost === 'number' ? stats.cost : null,
    tokens: stats.tokens ? { input: stats.tokens.input, output: stats.tokens.output } : null,
  }
}

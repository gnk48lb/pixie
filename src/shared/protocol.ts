/**
 * pixie's own backend interface. The UI knows these types only; how they are produced from pi's RPC
 * records lives in src/main/pi, so the backend can be replaced without touching the UI.
 */

export interface ImageAttachment {
  data: string
  mimeType: string
}

export type ToolArgs = Record<string, unknown>

export type AssistantBlock =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string; redacted?: boolean }
  | { kind: 'tool'; toolCallId: string; name: string; args: ToolArgs }

export type StopReason = 'stop' | 'length' | 'toolUse' | 'error' | 'aborted' | 'other'

export interface ModelInfo {
  provider: string
  id: string
  name: string
  imageInput: boolean
}

export interface SessionInfo {
  model: ModelInfo | null
  thinkingLevel: string | null
  sessionName: string | null
  sessionFile: string | null
  context: { tokens: number | null; window: number; percent: number | null } | null
  costUsd: number | null
  /** Totals of the whole session, as the provider reported them. */
  tokens: { input: number; output: number } | null
}

export type Dialog =
  | { id: string; method: 'select'; title: string; options: DialogOption[]; timeoutMs?: number }
  | { id: string; method: 'confirm'; title: string; message: string; timeoutMs?: number }
  | { id: string; method: 'input'; title: string; placeholder?: string; timeoutMs?: number }
  | { id: string; method: 'editor'; title: string; prefill?: string }

/** `label` is for display; `value` is the exact string the extension offered and must get back. */
export interface DialogOption {
  label: string
  value: string
}

export type DialogAnswer = { value: string } | { confirmed: boolean } | { cancelled: true }

export interface SlashCommand {
  name: string
  description: string
  source: 'extension' | 'prompt' | 'skill'
}

export interface ToolResult {
  text: string
  images: ImageAttachment[]
  /** Line diff of an edit: `+12 added`, `-12 removed`, ` 12 context`. */
  diff?: string
  isError: boolean
  durationMs?: number
}

export type NoticeLevel = 'info' | 'warning' | 'error'

export type SessionEvent =
  /** `all` when the process is replaced; `conversation` for a new session in the same process. */
  | { type: 'clear'; scope: 'all' | 'conversation' }
  | { type: 'project'; dir: string }
  | { type: 'run-start' }
  | { type: 'run-end'; aborted: boolean }
  | { type: 'user'; text: string; images: ImageAttachment[] }
  | { type: 'custom'; label: string; text: string }
  | { type: 'assistant-start' }
  | { type: 'assistant-delta'; index: number; kind: 'text' | 'thinking'; delta: string }
  | { type: 'assistant-tool'; index: number; toolCallId: string; name: string }
  | { type: 'assistant-block'; index: number; block: AssistantBlock }
  | { type: 'assistant-end'; blocks: AssistantBlock[]; stopReason: StopReason; error?: string; outputTokens: number }
  | { type: 'usage'; outputTokens: number }
  | { type: 'tool-start'; toolCallId: string; name: string; args: ToolArgs }
  | { type: 'tool-update'; toolCallId: string; text: string }
  | { type: 'tool-end'; toolCallId: string; name: string; result: ToolResult }
  | { type: 'queue'; steering: string[]; followUp: string[] }
  | { type: 'status'; key: string; text: string | null }
  | { type: 'widget'; key: string; lines: string[] | null; placement: 'above' | 'below' }
  | { type: 'notice'; level: NoticeLevel; text: string }
  | { type: 'dialog'; dialog: Dialog }
  | { type: 'dialog-gone'; id: string }
  | { type: 'draft'; text: string }
  | { type: 'retry'; attempt: number; maxAttempts: number; error: string }
  | { type: 'retry-end' }
  | { type: 'compaction'; phase: 'start' | 'end'; error?: string }
  | { type: 'info'; info: SessionInfo }
  | { type: 'exit'; code: number | null; stderr: string }

export interface StartupInfo {
  recents: string[]
  piVersion: string
}

export type OpenResult = { ok: true; dir: string } | { ok: false; error: string | null }

export type SendMode = 'steer' | 'followUp'

/** What the preload script exposes as `window.pixie`. Every call names one operation; nothing forwards raw RPC. */
export interface PixieApi {
  startup(): Promise<StartupInfo>
  pickFolder(): Promise<string | null>
  openProject(dir: string): Promise<OpenResult>
  /** Sends a message; while a run is active it is queued as `mode`. */
  send(text: string, images: ImageAttachment[], mode: SendMode): Promise<void>
  /** Aborts the run and returns the queued messages that were dropped, so the composer can get them back. */
  stop(): Promise<string[]>
  clearQueue(): Promise<string[]>
  newSession(): Promise<void>
  restart(): Promise<void>
  answerDialog(id: string, answer: DialogAnswer): Promise<void>
  commands(): Promise<SlashCommand[]>
  openExternal(url: string): Promise<void>
  onEvents(listener: (events: SessionEvent[]) => void): () => void
}

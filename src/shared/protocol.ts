/**
 * Pincers' own backend interface. The UI knows these types only; how they are produced from pi's RPC
 * records lives in src/main/pi, so the backend can be replaced without touching the UI.
 */

import type { Look } from './settings.ts'
import type { DiffLine } from './tools.ts'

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

/** A model that can be switched to. */
export interface ModelOption {
  provider: string
  id: string
  name: string
  contextWindow: number
}

/** A session pi has saved. */
export interface SavedSession {
  file: string
  dir: string
  title: string
  /** Time of the last message, in milliseconds. */
  modified: number
}

export interface ModelRef {
  provider: string
  id: string
}

/** Pincers' own settings, as far as the window shows them. */
export interface Settings extends Look {
  /** Where Export writes sessions. Null until the person has chosen a folder. */
  exportDir: string | null
  /** The model that names new sessions. Null goes by the session's own. */
  titleModel: ModelRef | null
}

export type SettingsChange = Partial<Look> & { titleModel?: ModelRef | null }

/** A null error: the person gave up when asked where the export should go. */
export type ExportResult = { ok: true; path: string } | { ok: false; error: string | null }

/** A file that differs from the last commit. */
export interface ChangedFile {
  /** Relative to the project folder, with forward slashes. */
  path: string
  /** Where a renamed file was. */
  oldPath?: string
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked'
  additions: number
  deletions: number
  /** Why there is no content to show. */
  omitted?: 'binary' | 'large' | 'folder'
  hunks: DiffHunk[]
}

export interface DiffHunk {
  /** What git prints next to the line numbers, usually the surrounding function. */
  context: string
  lines: DiffLine[]
}

export type Changes =
  /** `truncated` when there are more files than are listed. */
  | { ok: true; files: ChangedFile[]; truncated: boolean }
  | { ok: false; reason: 'no-git' | 'not-a-repo' }
  | { ok: false; reason: 'error'; message: string }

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
  /** `all` when the session is replayed from the start; `conversation` when pi moved to another one. */
  | { type: 'clear'; scope: 'all' | 'conversation' }
  /** pi was started again for a session that was asleep. The conversation stays. */
  | { type: 'wake' }
  /** Saved history is being read. */
  | { type: 'loading'; loading: boolean }
  /** `file`: the saved session being opened, which pi reports only once it has started. */
  | { type: 'project'; dir: string; file?: string }
  | { type: 'run-start' }
  /** The person pressed Stop. An extension that aborts a run does not send this. */
  | { type: 'stopping' }
  /** pi has nothing left to do: retries, compaction and queued messages are over too. */
  | { type: 'run-end'; aborted: boolean }
  /** `at`: when pi recorded the message, in milliseconds. */
  | { type: 'user'; text: string; images: ImageAttachment[]; at?: number }
  | { type: 'custom'; label: string; text: string }
  | { type: 'assistant-start' }
  | { type: 'assistant-delta'; index: number; kind: 'text' | 'thinking'; delta: string }
  | { type: 'assistant-tool'; index: number; toolCallId: string; name: string }
  | { type: 'assistant-block'; index: number; block: AssistantBlock }
  | { type: 'assistant-end'; blocks: AssistantBlock[]; stopReason: StopReason; error?: string; outputTokens: number; at?: number }
  | { type: 'usage'; outputTokens: number }
  | { type: 'tool-start'; toolCallId: string; name: string; args: ToolArgs }
  | { type: 'tool-update'; toolCallId: string; text: string }
  | { type: 'tool-end'; toolCallId: string; name: string; result: ToolResult }
  | { type: 'queue'; steering: string[]; followUp: string[] }
  | { type: 'status'; key: string; text: string | null }
  | { type: 'widget'; key: string; lines: string[] | null; placement: 'above' | 'below' }
  /** `file`: one the notice is about, which it offers to show in its folder. */
  | { type: 'notice'; level: NoticeLevel; text: string; file?: string }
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
  /** The sessions as they were last listed, to show until they are listed again. */
  saved: SavedSession[]
  /** A reminder clicked while the window was starting. */
  show: ShowRequest | null
  settings: Settings
}

/** A reminder that was clicked: the session it was about, by id while it is open, else by its file. */
export interface ShowRequest {
  session: string | null
  file: string | null
}

/** Events of one open session. */
export interface SessionBatch {
  session: string
  events: SessionEvent[]
}

export type OpenResult = { ok: true; session: string; dir: string } | { ok: false; error: string | null }

export type SendMode = 'steer' | 'followUp'

/** What a terminal printed, or that its shell ended. */
export interface TerminalEvent {
  id: string
  data?: string
  exit?: number
}

export interface OpenedTerminal {
  id: string
  started: boolean
  /** Set on Windows: the build whose ConPTY draws the screen, which the terminal view allows for. */
  conptyBuild?: number
}

/** What the preload script exposes as `window.pincers`. Every call names one operation; nothing forwards raw RPC. */
export interface PincersApi {
  startup(): Promise<StartupInfo>
  pickFolder(): Promise<string | null>
  /** Starts a new session in the folder. */
  openProject(dir: string): Promise<OpenResult>
  listSessions(): Promise<SavedSession[]>
  /**
   * Deletes a session from the last list, file and all. One at work is refused. Returns the open
   * sessions that were closed for it.
   */
  deleteSession(file: string): Promise<string[]>
  /** Opens a session from the last list. One that is already open is returned as it is. */
  openSaved(file: string): Promise<OpenResult>
  /** Says which session is on screen; the others may be put to sleep. */
  activate(session: string | null): Promise<void>
  /** Sends a message; while a run is active it is queued as `mode`. */
  send(session: string, text: string, images: ImageAttachment[], mode: SendMode): Promise<void>
  /** Aborts the run and returns the queued messages that were dropped, so the composer can get them back. */
  stop(session: string): Promise<string[]>
  clearQueue(session: string): Promise<string[]>
  restart(session: string): Promise<void>
  answerDialog(session: string, id: string, answer: DialogAnswer): Promise<void>
  commands(session: string): Promise<SlashCommand[]>
  /** The models that can be used, and the thinking levels of the current one. */
  models(session: string): Promise<{ models: ModelOption[]; levels: string[] }>
  setModel(session: string, provider: string, modelId: string): Promise<void>
  setThinkingLevel(session: string, level: string): Promise<void>
  /** The shell of the session's folder, started when there is none. */
  openTerminal(session: string, cols: number, rows: number): Promise<OpenedTerminal>
  writeTerminal(id: string, data: string): Promise<void>
  resizeTerminal(id: string, cols: number, rows: number): Promise<void>
  onTerminal(listener: (event: TerminalEvent) => void): () => void
  /** What changed in the session's folder since the last commit, read with git. */
  changes(session: string): Promise<Changes>
  openExternal(url: string): Promise<void>
  /** Takes what of the change is one of the choices. The settings as they then are come through onSettings. */
  changeSettings(change: SettingsChange): Promise<void>
  /** Has the person pick the export folder in the system's dialog. */
  chooseExportDir(): Promise<void>
  /** Opens the export folder in the system's file manager. */
  openExportDir(): Promise<void>
  /** The models that can be picked to name sessions. */
  titleModels(): Promise<ModelOption[]>
  /** Writes what was said in a session from the last list into the export folder, as Markdown. */
  exportSession(file: string): Promise<ExportResult>
  /** Shows a file exported since Pincers started, in its folder. */
  showExport(path: string): Promise<void>
  onEvents(listener: (batches: SessionBatch[]) => void): () => void
  /** A reminder was clicked. */
  onShow(listener: (request: ShowRequest) => void): () => void
  onSettings(listener: (settings: Settings) => void): () => void
}

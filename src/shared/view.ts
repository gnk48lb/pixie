/** The UI state, rebuilt from backend events by a pure function so it can be tested without a window. */
import { estimateTokens } from './format.ts'
import type {
  AssistantBlock,
  Dialog,
  ImageAttachment,
  NoticeLevel,
  SessionEvent,
  SessionInfo,
  ToolArgs,
} from './protocol.ts'

export type ToolStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled'

export interface ToolState {
  id: string
  name: string
  args: ToolArgs
  status: ToolStatus
  output: string
  images: ImageAttachment[]
  diff?: string
  startedAt?: number
  durationMs?: number
}

export interface AssistantItem {
  kind: 'assistant'
  id: number
  /** Indexed by the content index pi streams, so there can be holes while streaming. */
  blocks: (AssistantBlock | undefined)[]
  streaming: boolean
  error?: string
  aborted?: boolean
  at?: number
}

export type Item =
  | { kind: 'user'; id: number; text: string; images: ImageAttachment[]; at?: number }
  | AssistantItem
  | { kind: 'custom'; id: number; label: string; text: string }
  | { kind: 'notice'; id: number; level: NoticeLevel; text: string }

export interface Toast {
  id: number
  level: NoticeLevel
  text: string
  /** One the notice is about, which it offers to show in its folder. */
  file?: string
}

export interface View {
  projectDir: string | null
  /** The saved session this view was opened from, for the time before `info` says it. */
  file: string | null
  items: Item[]
  tools: Record<string, ToolState>
  running: boolean
  runStartedAt: number | null
  /** The person pressed Stop during the run under way. */
  stopping: boolean
  /** Output tokens of the messages finished in this run. */
  finishedTokens: number
  /** Guess for the message being streamed, from the text received. */
  estimatedTokens: number
  /** What the provider reported so far for that message; many report only at the end. */
  reportedTokens: number
  queue: { steering: string[]; followUp: string[] }
  statuses: Record<string, string>
  widgets: Record<string, { lines: string[]; placement: 'above' | 'below' }>
  dialogs: Dialog[]
  toasts: Toast[]
  /** Text an extension put into the composer; `seq` changes each time. */
  draft: { text: string; seq: number } | null
  info: SessionInfo | null
  retry: { attempt: number; maxAttempts: number; error: string } | null
  compacting: boolean
  /** Saved history is on its way. */
  loading: boolean
  exit: { code: number | null; stderr: string } | null
  nextId: number
}

export type ViewEvent = SessionEvent | { type: 'toast-gone'; id: number }

export const initialView: View = {
  projectDir: null,
  file: null,
  items: [],
  tools: {},
  running: false,
  runStartedAt: null,
  stopping: false,
  finishedTokens: 0,
  estimatedTokens: 0,
  reportedTokens: 0,
  queue: { steering: [], followUp: [] },
  statuses: {},
  widgets: {},
  dialogs: [],
  toasts: [],
  draft: null,
  info: null,
  retry: null,
  compacting: false,
  loading: false,
  exit: null,
  nextId: 1,
}

export function streamingTokens(view: View): number {
  return Math.round(view.finishedTokens + Math.max(view.reportedTokens, view.estimatedTokens))
}

export function reduce(view: View, event: ViewEvent, now: number = Date.now()): View {
  switch (event.type) {
    case 'clear':
      if (event.scope === 'all') return { ...initialView, nextId: view.nextId }
      return {
        ...initialView,
        nextId: view.nextId,
        projectDir: view.projectDir,
        statuses: view.statuses,
        widgets: view.widgets,
        info: view.info,
        toasts: view.toasts,
      }
    case 'project':
      return { ...view, projectDir: event.dir, file: event.file ?? null }
    case 'wake':
      // What the old process put on screen goes; the new one sends its own.
      return { ...view, statuses: {}, widgets: {}, queue: initialView.queue, dialogs: [], retry: null, compacting: false, exit: null }
    case 'loading':
      return { ...view, loading: event.loading }
    case 'run-start':
      if (view.running) return view
      return {
        ...view,
        running: true,
        runStartedAt: now,
        stopping: false,
        finishedTokens: 0,
        estimatedTokens: 0,
        reportedTokens: 0,
        exit: null,
      }
    case 'stopping':
      return { ...view, stopping: true }
    case 'run-end':
      return { ...settle(view), running: false, runStartedAt: null, stopping: false, retry: null }
    case 'user':
      return push(view, { kind: 'user', id: view.nextId, text: event.text, images: event.images, at: event.at })
    case 'custom':
      return push(view, { kind: 'custom', id: view.nextId, label: event.label, text: event.text })
    case 'assistant-start':
      return {
        ...push(view, { kind: 'assistant', id: view.nextId, blocks: [], streaming: true }),
        estimatedTokens: 0,
        reportedTokens: 0,
      }
    case 'assistant-delta': {
      const next = updateStreaming(view, (item) => {
        const old = item.blocks[event.index]
        const text = (old && old.kind !== 'tool' ? old.text : '') + event.delta
        return withBlock(item, event.index, { kind: event.kind, text })
      })
      return { ...next, estimatedTokens: next.estimatedTokens + estimateTokens(event.delta) }
    }
    case 'assistant-tool': {
      const next = updateStreaming(view, (item) =>
        withBlock(item, event.index, { kind: 'tool', toolCallId: event.toolCallId, name: event.name, args: {} }),
      )
      return addPendingTool(next, event.toolCallId, event.name, {})
    }
    case 'assistant-block': {
      const next = updateStreaming(view, (item) => withBlock(item, event.index, event.block))
      return event.block.kind === 'tool'
        ? addPendingTool(next, event.block.toolCallId, event.block.name, event.block.args)
        : next
    }
    case 'assistant-end': {
      const finished: Partial<AssistantItem> = {
        blocks: event.blocks,
        streaming: false,
        error: event.stopReason === 'error' ? (event.error ?? 'The request failed') : undefined,
        aborted: event.stopReason === 'aborted',
        at: event.at,
      }
      let next = view.items.some(isStreaming)
        ? updateStreaming(view, (item) => ({ ...item, ...finished }))
        : push(view, { kind: 'assistant', id: view.nextId, blocks: [], streaming: false, ...finished } as AssistantItem)
      // pi runs none of the calls of a message that failed or was cut off.
      const dropped = event.stopReason === 'error' || event.stopReason === 'aborted'
      for (const block of event.blocks) {
        if (block.kind !== 'tool') continue
        next = addPendingTool(next, block.toolCallId, block.name, block.args)
        if (dropped && next.tools[block.toolCallId]?.status === 'pending') {
          next = setTool(next, block.toolCallId, { status: 'cancelled' })
        }
      }
      return {
        ...next,
        finishedTokens: next.finishedTokens + (event.outputTokens || next.estimatedTokens),
        estimatedTokens: 0,
        reportedTokens: 0,
      }
    }
    case 'usage':
      return { ...view, reportedTokens: event.outputTokens }
    case 'tool-start':
      return setTool(view, event.toolCallId, {
        name: event.name,
        args: event.args,
        status: 'running',
        startedAt: now,
      })
    case 'tool-update':
      return view.tools[event.toolCallId] ? setTool(view, event.toolCallId, { output: event.text }) : view
    case 'tool-end':
      return setTool(view, event.toolCallId, {
        name: event.name,
        status: event.result.isError ? 'error' : 'done',
        output: event.result.text,
        images: event.result.images,
        diff: event.result.diff,
        durationMs: event.result.durationMs,
      })
    case 'queue':
      return { ...view, queue: { steering: event.steering, followUp: event.followUp } }
    case 'status':
      return { ...view, statuses: withKey(view.statuses, event.key, event.text) }
    case 'widget':
      return {
        ...view,
        widgets: withKey(
          view.widgets,
          event.key,
          event.lines ? { lines: event.lines, placement: event.placement } : null,
        ),
      }
    case 'notice':
      return {
        ...view,
        toasts: [...view.toasts.slice(-3), { id: view.nextId, level: event.level, text: event.text, file: event.file }],
        nextId: view.nextId + 1,
      }
    case 'toast-gone':
      return { ...view, toasts: view.toasts.filter((toast) => toast.id !== event.id) }
    case 'dialog':
      return { ...view, dialogs: [...view.dialogs, event.dialog] }
    case 'dialog-gone':
      return { ...view, dialogs: view.dialogs.filter((dialog) => dialog.id !== event.id) }
    case 'draft':
      return { ...view, draft: { text: event.text, seq: (view.draft?.seq ?? 0) + 1 } }
    case 'retry':
      return { ...view, retry: { attempt: event.attempt, maxAttempts: event.maxAttempts, error: event.error } }
    case 'retry-end':
      return { ...view, retry: null }
    case 'compaction': {
      if (event.phase === 'start') return { ...view, compacting: true }
      const done = { ...view, compacting: false }
      return push(done, {
        kind: 'notice',
        id: done.nextId,
        level: event.error ? 'error' : 'info',
        text: event.error ? `Compaction failed: ${event.error}` : 'Context compacted',
      })
    }
    case 'info':
      return { ...view, info: event.info }
    case 'exit':
      return {
        ...settle(view),
        running: false,
        runStartedAt: null,
        stopping: false,
        retry: null,
        compacting: false,
        dialogs: [],
        exit: { code: event.code, stderr: event.stderr },
      }
  }
}

function isStreaming(item: Item): item is AssistantItem {
  return item.kind === 'assistant' && item.streaming
}

function push(view: View, item: Item): View {
  return { ...view, items: [...view.items, item], nextId: view.nextId + 1 }
}

function updateStreaming(view: View, change: (item: AssistantItem) => AssistantItem): View {
  for (let i = view.items.length - 1; i >= 0; i--) {
    const item = view.items[i]!
    if (isStreaming(item)) {
      const items = view.items.slice()
      items[i] = change(item)
      return { ...view, items }
    }
  }
  return view
}

function withBlock(item: AssistantItem, index: number, block: AssistantBlock): AssistantItem {
  const blocks = item.blocks.slice()
  blocks[index] = block
  return { ...item, blocks }
}

function addPendingTool(view: View, id: string, name: string, args: ToolArgs): View {
  const old = view.tools[id]
  if (old && old.status !== 'pending') return view
  return setTool(view, id, { name, args })
}

function setTool(view: View, id: string, change: Partial<ToolState>): View {
  const old: ToolState = view.tools[id] ?? { id, name: '', args: {}, status: 'pending', output: '', images: [] }
  return { ...view, tools: { ...view.tools, [id]: { ...old, ...change } } }
}

/** Nothing is streaming or running any more: close open messages and mark unfinished calls. */
function settle(view: View): View {
  const tools = { ...view.tools }
  for (const [id, tool] of Object.entries(tools)) {
    if (tool.status === 'pending' || tool.status === 'running') tools[id] = { ...tool, status: 'cancelled' }
  }
  const items = view.items.map((item) => (isStreaming(item) ? { ...item, streaming: false } : item))
  return { ...view, tools, items }
}

function withKey<T>(record: Record<string, T>, key: string, value: T | null): Record<string, T> {
  const next = { ...record }
  if (value === null) delete next[key]
  else next[key] = value
  return next
}

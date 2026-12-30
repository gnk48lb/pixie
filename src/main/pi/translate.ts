/** Turns pi's RPC records into Pincers' events. The only file that knows both shapes. */
import type { JsonAgentSessionEvent, RpcExtensionUIRequest } from '@earendil-works/pi-coding-agent'
import { stripAnsi } from '../../shared/ansi.ts'
import type {
  AssistantBlock,
  Dialog,
  ImageAttachment,
  SessionEvent,
  StopReason,
  ToolArgs,
  ToolResult,
} from '../../shared/protocol.ts'

export type AgentMessage = Extract<JsonAgentSessionEvent, { type: 'message_end' }>['message']

interface ExtensionErrorRecord {
  type: 'extension_error'
  extensionPath: string
  event: string
  error: string
}

/** Everything pi writes to stdout except command responses. */
export type PiEvent = JsonAgentSessionEvent | RpcExtensionUIRequest | ExtensionErrorRecord

type Content = string | ReadonlyArray<{ type: string; text?: string; data?: string; mimeType?: string }>

export function textOf(content: Content): string {
  if (typeof content === 'string') return content
  return content.map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join('')
}

export function imagesOf(content: Content): ImageAttachment[] {
  if (typeof content === 'string') return []
  return content
    .filter((part) => part.type === 'image')
    .map((part) => ({ data: part.data ?? '', mimeType: part.mimeType ?? 'image/png' }))
}

type AssistantContent = Extract<AgentMessage, { role: 'assistant' }>['content']

export function blocksOf(content: AssistantContent): AssistantBlock[] {
  return content.map((part): AssistantBlock => {
    switch (part.type) {
      case 'text':
        return { kind: 'text', text: part.text }
      case 'thinking':
        return { kind: 'thinking', text: part.thinking, redacted: part.redacted }
      case 'toolCall':
        return { kind: 'tool', toolCallId: part.id, name: part.name, args: (part.arguments ?? {}) as ToolArgs }
    }
  })
}

function stopReason(reason: string): StopReason {
  return reason === 'stop' || reason === 'length' || reason === 'toolUse' || reason === 'error' || reason === 'aborted'
    ? reason
    : 'other'
}

export function assistantEnd(message: Extract<AgentMessage, { role: 'assistant' }>): SessionEvent {
  return {
    type: 'assistant-end',
    blocks: blocksOf(message.content),
    stopReason: stopReason(message.stopReason),
    error: message.errorMessage,
    outputTokens: message.usage?.output ?? 0,
    at: message.timestamp,
  }
}

export function toolResult(
  content: Content,
  details: unknown,
  isError: boolean,
  durationMs: number | undefined,
): ToolResult {
  const diff = (details as { diff?: unknown } | null | undefined)?.diff
  return {
    // Commands often color their output; the codes are noise outside a terminal.
    text: stripAnsi(textOf(content)),
    images: imagesOf(content),
    diff: typeof diff === 'string' ? diff : undefined,
    isError,
    durationMs,
  }
}

/** A message that is complete the moment it appears: the user's own, or one an extension added. */
export function messageEvent(message: AgentMessage): SessionEvent | null {
  switch (message.role) {
    case 'user':
      return { type: 'user', text: textOf(message.content), images: imagesOf(message.content), at: message.timestamp }
    case 'custom':
      return message.display ? { type: 'custom', label: message.customType, text: textOf(message.content) } : null
    default:
      return null
  }
}

export function translate(record: PiEvent): SessionEvent[] {
  switch (record.type) {
    case 'agent_start':
      return [{ type: 'run-start' }]
    case 'agent_settled':
      return [{ type: 'run-end', aborted: record.aborted }]
    case 'message_start': {
      if (record.message.role === 'assistant') return [{ type: 'assistant-start' }]
      const event = messageEvent(record.message)
      return event ? [event] : []
    }
    case 'message_end':
      return record.message.role === 'assistant' ? [assistantEnd(record.message)] : []
    case 'message_update': {
      const update = record.assistantMessageEvent
      const events: SessionEvent[] = []
      switch (update.type) {
        case 'text_delta':
        case 'thinking_delta':
          events.push({
            type: 'assistant-delta',
            index: update.contentIndex,
            kind: update.type === 'text_delta' ? 'text' : 'thinking',
            delta: update.delta,
          })
          break
        case 'toolcall_start':
          events.push({
            type: 'assistant-tool',
            index: update.contentIndex,
            toolCallId: update.id,
            name: update.toolName,
          })
          break
        case 'text_end':
          events.push({
            type: 'assistant-block',
            index: update.contentIndex,
            block: { kind: 'text', text: update.content },
          })
          break
        case 'thinking_end':
          events.push({
            type: 'assistant-block',
            index: update.contentIndex,
            block: { kind: 'thinking', text: update.content },
          })
          break
        case 'toolcall_end':
          events.push({
            type: 'assistant-block',
            index: update.contentIndex,
            block: {
              kind: 'tool',
              toolCallId: update.toolCall.id,
              name: update.toolCall.name,
              args: update.toolCall.arguments as ToolArgs,
            },
          })
          break
      }
      if (record.usage?.output) events.push({ type: 'usage', outputTokens: record.usage.output })
      return events
    }
    case 'tool_execution_start':
      return [
        { type: 'tool-start', toolCallId: record.toolCallId, name: record.toolName, args: record.args as ToolArgs },
      ]
    case 'tool_execution_update':
      return [
        {
          type: 'tool-update',
          toolCallId: record.toolCallId,
          text: stripAnsi(textOf(record.partialResult?.content ?? [])),
        },
      ]
    case 'tool_execution_end':
      return [
        {
          type: 'tool-end',
          toolCallId: record.toolCallId,
          name: record.toolName,
          result: toolResult(
            record.result?.content ?? [],
            record.result?.details,
            record.isError,
            record.durationMs,
          ),
        },
      ]
    case 'queue_update':
      return [{ type: 'queue', steering: [...record.steering], followUp: [...record.followUp] }]
    case 'auto_retry_start':
      return [
        { type: 'retry', attempt: record.attempt, maxAttempts: record.maxAttempts, error: record.errorMessage },
      ]
    case 'auto_retry_end':
      return record.success
        ? [{ type: 'retry-end' }]
        : [{ type: 'retry-end' }, { type: 'notice', level: 'error', text: record.finalError ?? 'Retries failed' }]
    case 'compaction_start':
      return [{ type: 'compaction', phase: 'start' }]
    case 'compaction_end':
      return [{ type: 'compaction', phase: 'end', error: record.aborted ? 'aborted' : record.errorMessage }]
    case 'extension_error':
      return [{ type: 'notice', level: 'warning', text: `Extension error (${record.event}): ${record.error}` }]
    case 'extension_ui_request':
      return translateUi(record)
    default:
      return []
  }
}

function translateUi(request: RpcExtensionUIRequest): SessionEvent[] {
  switch (request.method) {
    case 'select':
    case 'confirm':
    case 'input':
    case 'editor':
      return [{ type: 'dialog', dialog: dialogOf(request) }]
    case 'notify':
      return [{ type: 'notice', level: request.notifyType ?? 'info', text: stripAnsi(request.message) }]
    case 'setStatus': {
      const text = request.statusText === undefined ? '' : stripAnsi(request.statusText).trim()
      return [{ type: 'status', key: request.statusKey, text: text || null }]
    }
    case 'setWidget':
      return [
        {
          type: 'widget',
          key: request.widgetKey,
          lines: request.widgetLines?.map(stripAnsi) ?? null,
          placement: request.widgetPlacement === 'belowEditor' ? 'below' : 'above',
        },
      ]
    case 'set_editor_text':
      return [{ type: 'draft', text: request.text }]
    default:
      return []
  }
}

function dialogOf(
  request: Extract<RpcExtensionUIRequest, { method: 'select' | 'confirm' | 'input' | 'editor' }>,
): Dialog {
  const title = stripAnsi(request.title)
  switch (request.method) {
    case 'select':
      return {
        id: request.id,
        method: 'select',
        title,
        options: request.options.map((value) => ({ value, label: stripAnsi(value) })),
        timeoutMs: request.timeout,
      }
    case 'confirm':
      return {
        id: request.id,
        method: 'confirm',
        title,
        message: stripAnsi(request.message ?? ''),
        timeoutMs: request.timeout,
      }
    case 'input':
      return {
        id: request.id,
        method: 'input',
        title,
        placeholder: request.placeholder,
        timeoutMs: request.timeout,
      }
    case 'editor':
      return { id: request.id, method: 'editor', title, prefill: request.prefill }
  }
}

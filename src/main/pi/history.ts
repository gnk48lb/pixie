import type { SessionEvent } from '../../shared/protocol.ts'
import { type AgentMessage, assistantEnd, messageEvent, toolResult } from './translate.ts'

/** Replays stored messages as the events that would have built them live. */
export function historyEvents(messages: AgentMessage[]): SessionEvent[] {
  const events: SessionEvent[] = []
  for (const message of messages) {
    switch (message.role) {
      case 'assistant':
        events.push({ type: 'assistant-start' }, assistantEnd(message))
        break
      case 'toolResult':
        events.push({
          type: 'tool-end',
          toolCallId: message.toolCallId,
          name: message.toolName,
          result: toolResult(message.content, message.details, message.isError, undefined),
        })
        break
      case 'compactionSummary':
        events.push({ type: 'compaction', phase: 'end' })
        break
      default: {
        const event = messageEvent(message)
        if (event) events.push(event)
      }
    }
  }
  // Calls without a stored result never finished.
  events.push({ type: 'run-end', aborted: false })
  return events
}

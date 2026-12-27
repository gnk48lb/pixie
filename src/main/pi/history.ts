import type { SessionEntry } from '@earendil-works/pi-coding-agent'
import type { SessionEvent } from '../../shared/protocol.ts'
import { type AgentMessage, assistantEnd, messageEvent, toolResult } from './translate.ts'

const FENCE = '````'

/** The entries from the start of the session to its current leaf. A session file is a tree. */
export function branchOf(entries: SessionEntry[], leafId: string | null): SessionEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const branch: SessionEntry[] = []
  let entry = leafId ? byId.get(leafId) : undefined
  // The length check ends a damaged file whose parents form a loop.
  while (entry && branch.length < entries.length) {
    branch.push(entry)
    entry = entry.parentId ? byId.get(entry.parentId) : undefined
  }
  return branch.reverse()
}

/** Replays a branch as the events that would have built it live, including what compaction dropped. */
export function historyEvents(branch: SessionEntry[]): SessionEvent[] {
  const events: SessionEvent[] = []
  for (const entry of branch) {
    if (entry.type === 'message') events.push(...messageEvents(entry.message as AgentMessage))
    else if (entry.type === 'compaction') events.push({ type: 'compaction', phase: 'end' })
    else if (entry.type === 'custom_message') {
      const { customType, content, display } = entry
      events.push(...messageEvents({ role: 'custom', customType, content, display } as AgentMessage))
    }
  }
  // Calls without a stored result never finished.
  events.push({ type: 'run-end', aborted: false })
  return events
}

function messageEvents(message: AgentMessage): SessionEvent[] {
  switch (message.role) {
    case 'assistant':
      return [{ type: 'assistant-start' }, assistantEnd(message)]
    case 'toolResult':
      return [
        {
          type: 'tool-end',
          toolCallId: message.toolCallId,
          name: message.toolName,
          result: toolResult(message.content, message.details, message.isError, undefined),
        },
      ]
    case 'bashExecution':
      // A command typed with `!` in pi's terminal.
      return [{ type: 'custom', label: 'bash', text: `${FENCE}\n$ ${message.command}\n${message.output}\n${FENCE}` }]
    default: {
      const event = messageEvent(message)
      return event ? [event] : []
    }
  }
}

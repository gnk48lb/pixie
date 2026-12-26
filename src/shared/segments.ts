import type { ImageAttachment, NoticeLevel } from './protocol.ts'
import type { Item } from './view.ts'

export type GroupEntry =
  | { type: 'tool'; id: string }
  | { type: 'thinking'; key: string; text: string; live: boolean }

export type Segment =
  | { type: 'user'; key: string; text: string; images: ImageAttachment[] }
  | { type: 'text'; key: string; text: string; live: boolean }
  | { type: 'group'; key: string; entries: GroupEntry[] }
  | { type: 'custom'; key: string; label: string; text: string }
  | { type: 'notice'; key: string; level: NoticeLevel; text: string }
  | { type: 'error'; key: string; text: string }

/**
 * Lays the conversation out for display. Tool calls and thinking that follow each other, even across
 * several assistant messages, fold into one group; anything the reader is meant to read ends the group.
 */
export function buildSegments(items: Item[]): Segment[] {
  const segments: Segment[] = []
  let group: Extract<Segment, { type: 'group' }> | null = null

  const add = (segment: Segment) => {
    group = null
    segments.push(segment)
  }
  const addToGroup = (entry: GroupEntry) => {
    if (!group) {
      group = { type: 'group', key: `group:${entry.type === 'tool' ? entry.id : entry.key}`, entries: [] }
      segments.push(group)
    }
    group.entries.push(entry)
  }

  for (const item of items) {
    const key = String(item.id)
    switch (item.kind) {
      case 'user':
        add({ type: 'user', key, text: item.text, images: item.images })
        break
      case 'custom':
        add({ type: 'custom', key, label: item.label, text: item.text })
        break
      case 'notice':
        add({ type: 'notice', key, level: item.level, text: item.text })
        break
      case 'assistant': {
        // `blocks` can have holes while streaming; forEach skips them.
        item.blocks.forEach((block, index) => {
          if (!block) return
          if (block.kind === 'tool') addToGroup({ type: 'tool', id: block.toolCallId })
          else if (block.text.trim() === '') return
          else if (block.kind === 'thinking') {
            const live = item.streaming && index === item.blocks.length - 1
            addToGroup({ type: 'thinking', key: `${key}:${index}`, text: block.text, live })
          } else add({ type: 'text', key: `${key}:${index}`, text: block.text, live: item.streaming })
        })
        if (item.error) add({ type: 'error', key: `${key}:error`, text: item.error })
        else if (item.aborted) add({ type: 'notice', key: `${key}:aborted`, level: 'info', text: 'Stopped' })
        break
      }
    }
  }
  return segments
}

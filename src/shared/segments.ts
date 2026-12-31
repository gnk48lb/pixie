import type { ImageAttachment, NoticeLevel } from './protocol.ts'
import type { Item, ToolState } from './view.ts'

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

export type ReplySegment = Exclude<Segment, { type: 'user' }>

/** Whether pi is still at work on something in the group. */
export function isLive(entries: GroupEntry[], tools: Record<string, ToolState>): boolean {
  return entries.some((entry) => {
    if (entry.type === 'thinking') return entry.live
    const status = tools[entry.id]?.status
    return status === 'running' || status === 'pending'
  })
}

/** The group that shows the run's timer: the last one at work. Null while none is, as when pi writes text. */
export function timedGroup(turns: Turn[], tools: Record<string, ToolState>): string | null {
  const groups = turns.flatMap((turn) => (turn.type === 'reply' ? turn.segments : [])).filter((segment) => segment.type === 'group')
  return groups.findLast((group) => isLive(group.entries, tools))?.key ?? null
}

export type Turn =
  /** A message of the person's own. */
  | { type: 'user'; key: string; text: string; images: ImageAttachment[]; at?: number }
  /**
   * Everything between two of those, which reads as one reply. `text` is what pi wrote in it, `at` when it
   * last spoke; `answered` is false when there is only what extensions and the app put there.
   */
  | { type: 'reply'; key: string; segments: ReplySegment[]; text: string; at?: number; answered: boolean }

export function buildTurns(items: Item[]): Turn[] {
  const turns: Turn[] = []
  let reply: Item[] = []
  const close = () => {
    if (reply.length === 0) return
    const segments = buildSegments(reply).filter((segment): segment is ReplySegment => segment.type !== 'user')
    const spoken = reply.filter((item) => item.kind === 'assistant')
    turns.push({
      type: 'reply',
      key: `reply:${reply[0]!.id}`,
      segments,
      text: segments.flatMap((segment) => (segment.type === 'text' ? [segment.text.trim()] : [])).join('\n\n'),
      at: spoken.at(-1)?.at,
      answered: spoken.length > 0,
    })
    reply = []
  }
  for (const item of items) {
    if (item.kind !== 'user') reply.push(item)
    else {
      close()
      turns.push({ type: 'user', key: String(item.id), text: item.text, images: item.images, at: item.at })
    }
  }
  close()
  return turns
}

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

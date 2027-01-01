import type { ImageAttachment, NoticeLevel } from './protocol.ts'
import { groupSummary, runningLabel, toolTitle, type ToolTitle } from './tools.ts'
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

/** Whether something in the group is unfinished: a call yet to run or running, or thinking being written. */
function isUnfinished(entries: GroupEntry[], tools: Record<string, ToolState>): boolean {
  return entries.some((entry) => {
    if (entry.type === 'thinking') return entry.live
    const status = tools[entry.id]?.status
    return status === 'running' || status === 'pending'
  })
}

/**
 * The groups pi is at work on, in the order shown; the last of them has the run's timer. A group is one while
 * something in it is unfinished and, while the run goes on (and was not stopped), while nothing follows it:
 * between a call that finished and the next reply, what pi does next will most likely go there.
 */
export function liveGroups(turns: Turn[], tools: Record<string, ToolState>, going: boolean): string[] {
  const last = turns.at(-1)
  const end = going && last?.type === 'reply' ? last.segments.at(-1) : undefined
  return turns
    .flatMap((turn) => (turn.type === 'reply' ? turn.segments : []))
    .flatMap((segment) =>
      segment.type === 'group' && (segment === end || isUnfinished(segment.entries, tools)) ? [segment.key] : [],
    )
}

/**
 * What heads a group. At rest, a summary of what was done. At work, the line that is current: the call waiting
 * for an answer, else what is under way, else the last line, which is what just finished.
 */
export function groupTitle(
  entries: GroupEntry[],
  tools: Record<string, ToolState>,
  live: boolean,
  waitingId: string | null,
  projectDir: string | null,
): ToolTitle {
  if (live) {
    const current =
      entries.find((entry) => entry.type === 'tool' && entry.id === waitingId) ??
      entries.findLast((entry) => (entry.type === 'thinking' ? entry.live : tools[entry.id]?.status === 'running')) ??
      entries.findLast((entry) => entry.type === 'thinking' || tools[entry.id] !== undefined)
    if (current?.type === 'thinking') return { text: current.live ? 'Thinking…' : 'Thought', mono: false }
    const call = current && tools[current.id]
    if (call) {
      // While its arguments are being written, the bare name of the tool would say little.
      const unwritten = call.status === 'pending' && Object.keys(call.args).length === 0
      return unwritten ? { text: runningLabel([call]), mono: false } : toolTitle(call.name, call.args, projectDir)
    }
  }
  const calls = entries.flatMap((entry) => (entry.type === 'tool' && tools[entry.id] ? [tools[entry.id]!] : []))
  return { text: groupSummary(calls) || 'Thought', mono: false }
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

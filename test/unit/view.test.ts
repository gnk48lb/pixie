import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '../../src/shared/protocol.ts'
import { buildSegments, buildTurns, groupTitle, liveGroups } from '../../src/shared/segments.ts'
import { initialView, reduce, streamingTokens, type View } from '../../src/shared/view.ts'

const apply = (events: SessionEvent[], view: View = initialView) =>
  events.reduce((state, event) => reduce(state, event, 1000), view)

const bash = (id: string, index: number): SessionEvent[] => [
  { type: 'assistant-block', index, block: { kind: 'tool', toolCallId: id, name: 'bash', args: { command: id } } },
]

describe('the view', () => {
  it('builds a message from deltas and replaces it with the final blocks', () => {
    const streaming = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      { type: 'assistant-delta', index: 0, kind: 'thinking', delta: 'hm' },
      { type: 'assistant-delta', index: 1, kind: 'text', delta: 'Hel' },
      { type: 'assistant-delta', index: 1, kind: 'text', delta: 'lo' },
    ])
    expect(streaming.items).toMatchObject([
      { kind: 'assistant', streaming: true, blocks: [{ text: 'hm' }, { kind: 'text', text: 'Hello' }] },
    ])
    const done = apply(
      [{ type: 'assistant-end', blocks: [{ kind: 'text', text: 'Hello!' }], stopReason: 'stop', outputTokens: 7 }],
      streaming,
    )
    expect(done.items).toMatchObject([{ streaming: false, blocks: [{ text: 'Hello!' }] }])
    expect(streamingTokens(done)).toBe(7)
  })

  it('counts an estimate until the provider reports usage', () => {
    const view = apply([
      { type: 'assistant-start' },
      { type: 'assistant-delta', index: 0, kind: 'text', delta: '中文四字' },
      { type: 'assistant-delta', index: 0, kind: 'text', delta: 'abcdefgh' },
    ])
    expect(streamingTokens(view)).toBe(6)
    expect(streamingTokens(apply([{ type: 'usage', outputTokens: 40 }], view))).toBe(40)
  })

  it('marks calls that never finished when the run ends', () => {
    const view = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      ...bash('a', 0),
      ...bash('b', 1),
      { type: 'tool-start', toolCallId: 'a', name: 'bash', args: { command: 'a' } },
      { type: 'run-end', aborted: true },
    ])
    expect(view.running).toBe(false)
    expect(view.tools['a']!.status).toBe('cancelled')
    expect(view.tools['b']!.status).toBe('cancelled')
  })

  it('does not reset a finished call when its message block arrives again', () => {
    const view = apply([
      { type: 'assistant-start' },
      ...bash('a', 0),
      { type: 'tool-end', toolCallId: 'a', name: 'bash', result: { text: 'ok', images: [], isError: false } },
      ...bash('a', 0),
    ])
    expect(view.tools['a']).toMatchObject({ status: 'done', output: 'ok', args: { command: 'a' } })
  })

  it('keeps the project and extension surfaces across a new conversation, not across a new process', () => {
    const view = apply([
      { type: 'project', dir: '/p' },
      { type: 'status', key: 's', text: 'on' },
      { type: 'user', text: 'hi', images: [] },
    ])
    const fresh = apply([{ type: 'clear', scope: 'conversation' }], view)
    expect(fresh).toMatchObject({ projectDir: '/p', statuses: { s: 'on' }, items: [] })
    expect(apply([{ type: 'clear', scope: 'all' }], view)).toMatchObject({ projectDir: null, statuses: {} })
  })

  it('keeps at most four notices', () => {
    const events = [1, 2, 3, 4, 5].map((n): SessionEvent => ({ type: 'notice', level: 'info', text: `${n}` }))
    expect(apply(events).toasts.map((toast) => toast.text)).toEqual(['2', '3', '4', '5'])
  })
})

describe('segments', () => {
  it('folds calls from consecutive messages into one group and breaks it at text', () => {
    const view = apply([
      { type: 'user', text: 'go', images: [] },
      { type: 'assistant-start' },
      {
        type: 'assistant-end',
        blocks: [
          { kind: 'thinking', text: 'plan' },
          { kind: 'tool', toolCallId: 'a', name: 'bash', args: {} },
        ],
        stopReason: 'toolUse',
        outputTokens: 1,
      },
      { type: 'assistant-start' },
      {
        type: 'assistant-end',
        blocks: [
          { kind: 'text', text: '  ' },
          { kind: 'tool', toolCallId: 'b', name: 'read', args: {} },
          { kind: 'text', text: 'Found it.' },
          { kind: 'tool', toolCallId: 'c', name: 'bash', args: {} },
        ],
        stopReason: 'aborted',
        outputTokens: 1,
      },
    ])
    expect(
      buildSegments(view.items).map((segment) =>
        segment.type === 'group' ? segment.entries.map((entry) => entry.type) : segment.type,
      ),
    ).toEqual(['user', ['thinking', 'tool', 'tool'], 'text', ['tool'], 'notice'])
  })

  it('shows the error of a failed request', () => {
    const view = apply([
      { type: 'assistant-start' },
      { type: 'assistant-end', blocks: [], stopReason: 'error', error: '401 invalid key', outputTokens: 0 },
    ])
    expect(buildSegments(view.items)).toMatchObject([{ type: 'error', text: '401 invalid key' }])
  })
})

describe('turns', () => {
  it('reads all that follows a message of the person as one reply, with what to copy and when it was', () => {
    const view = apply([
      { type: 'user', text: 'go', images: [], at: 10 },
      {
        type: 'assistant-end',
        blocks: [{ kind: 'text', text: 'Looking.\n' }, { kind: 'tool', toolCallId: 'c1', name: 'bash', args: {} }],
        stopReason: 'toolUse',
        outputTokens: 1,
        at: 20,
      },
      { type: 'assistant-end', blocks: [{ kind: 'thinking', text: 'hm' }, { kind: 'text', text: 'Done.' }], stopReason: 'stop', outputTokens: 1, at: 30 },
      { type: 'user', text: 'again', images: [], at: 40 },
      { type: 'custom', label: 'note', text: 'from an extension' },
    ])
    expect(buildTurns(view.items)).toMatchObject([
      { type: 'user', text: 'go', at: 10 },
      { type: 'reply', text: 'Looking.\n\nDone.', at: 30, answered: true, segments: [{ type: 'text' }, { type: 'group' }, { type: 'text' }] },
      { type: 'user', text: 'again', at: 40 },
      { type: 'reply', text: '', answered: false, segments: [{ type: 'custom' }] },
    ])
  })
})

const call = (id: string) => ({ kind: 'tool' as const, toolCallId: id, name: 'bash', args: { command: id } })
/** A message of pi's that asks for one call, and the call starting. */
const calls = (id: string): SessionEvent[] => [
  { type: 'assistant-start' },
  { type: 'assistant-end', blocks: [call(id)], stopReason: 'toolUse', outputTokens: 1 },
  { type: 'tool-start', toolCallId: id, name: 'bash', args: { command: id } },
]
const finishes = (id: string): SessionEvent => ({
  type: 'tool-end',
  toolCallId: id,
  name: 'bash',
  result: { text: 'ok', images: [], isError: false },
})
const says = (text: string): SessionEvent[] => [
  { type: 'assistant-start' },
  { type: 'assistant-end', blocks: [{ kind: 'text', text }], stopReason: 'stop', outputTokens: 1 },
]

describe('the run timer', () => {
  it('runs from the first start to the end, through retries and queued messages', () => {
    let view = reduce(initialView, { type: 'run-start' }, 1000)
    view = reduce(view, { type: 'retry', attempt: 1, maxAttempts: 3, error: '529' }, 2000)
    view = reduce(view, { type: 'run-start' }, 5000)
    view = reduce(view, { type: 'user', text: 'and then this', images: [] }, 6000)
    view = reduce(view, { type: 'run-start' }, 7000)
    expect(view.runStartedAt).toBe(1000)
    view = reduce(view, { type: 'run-end', aborted: false }, 9000)
    expect(view.runStartedAt).toBeNull()
    expect(reduce(view, { type: 'run-start' }, 12_000).runStartedAt).toBe(12_000)
  })

  it('is told when the person stops the run, until the next one', () => {
    const stopped = apply([{ type: 'run-start' }, { type: 'stopping' }])
    expect(stopped.stopping).toBe(true)
    expect(apply([{ type: 'run-end', aborted: true }], stopped).stopping).toBe(false)
    expect(apply([{ type: 'run-end', aborted: true }, { type: 'run-start' }], stopped).stopping).toBe(false)
  })

})

/** The groups that have the roses; the timer is on the last of them. */
const live = (view: View) => liveGroups(buildTurns(view.items), view.tools, view.running && !view.stopping)

describe('a group at work', () => {
  const first = () => apply([{ type: 'run-start' }, ...calls('a')])

  it('stays one from a call that finished until something follows it', () => {
    expect(live(first())).toEqual(['group:a'])
    const between = apply([finishes('a')], first())
    expect(live(between)).toEqual(['group:a'])
    // The next reply is under way, with nothing to show yet.
    expect(live(apply([{ type: 'assistant-start' }], between))).toEqual(['group:a'])
    const writing = apply(says('Now the tests.'), between)
    expect(live(writing)).toEqual([])
    expect(live(apply(calls('b'), writing))).toEqual(['group:b'])
  })

  it('is over at a steering message, at Stop and at the end of the run', () => {
    const between = apply([finishes('a')], first())
    expect(live(apply([{ type: 'user', text: 'and the header', images: [] }], between))).toEqual([])
    expect(live(apply([{ type: 'custom', label: 'note', text: 'from an extension' }], between))).toEqual([])
    expect(live(apply([{ type: 'stopping' }], between))).toEqual([])
    expect(live(apply([{ type: 'run-end', aborted: false }], between))).toEqual([])
  })

  it('is one with calls still to run, also when the same reply wrote text after them', () => {
    const view = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      { type: 'assistant-end', blocks: [call('a'), { kind: 'text', text: 'Then more.' }], stopReason: 'toolUse', outputTokens: 1 },
    ])
    expect(live(view)).toEqual(['group:a'])
  })

  it('takes the calls of a failed message as never run, so that none of its groups is at work', () => {
    const view = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      { type: 'assistant-end', blocks: [call('a')], stopReason: 'error', error: '529', outputTokens: 0 },
      { type: 'retry', attempt: 1, maxAttempts: 3, error: '529' },
    ])
    expect(view.tools.a!.status).toBe('cancelled')
    expect(live(view)).toEqual([])
  })
})

describe('the line that heads a group', () => {
  const title = (view: View, waitingId: string | null = null) => {
    const segment = buildTurns(view.items)
      .flatMap((turn) => (turn.type === 'reply' ? turn.segments : []))
      .findLast((segment) => segment.type === 'group')!
    return groupTitle(segment.entries, view.tools, live(view).includes(segment.key), waitingId, '/work')
  }
  const described = (id: string, name: string, args: Record<string, unknown>, index: number): SessionEvent => ({
    type: 'assistant-block',
    index,
    block: { kind: 'tool', toolCallId: id, name, args },
  })
  const start = (id: string, name: string, args: Record<string, unknown>): SessionEvent => ({
    type: 'tool-start',
    toolCallId: id,
    name,
    args,
  })

  it('is the call under way, then the one just finished, and a summary once the group is done', () => {
    const running = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      described('a', 'read', { path: '/work/src/export.py' }, 0),
      described('b', 'bash', { command: 'npm test', description: 'Run the tests' }, 1),
      start('a', 'read', { path: '/work/src/export.py' }),
    ])
    expect(title(running)).toEqual({ text: 'Read src/export.py', mono: false })
    const both = apply([start('b', 'bash', { command: 'npm test', description: 'Run the tests' })], running)
    expect(title(both)).toEqual({ text: 'Run the tests', mono: false })
    // The one a question is about comes first.
    expect(title(both, 'a')).toEqual({ text: 'Read src/export.py', mono: false })
    const done = apply([{ ...finishes('a'), name: 'read' } as SessionEvent, finishes('b')], both)
    expect(title(done)).toEqual({ text: 'Run the tests', mono: false })
    expect(title(apply([{ type: 'run-end', aborted: false }], done))).toEqual({ text: 'Read a file, ran a command', mono: false })
  })

  it('says what kind of call is coming while its arguments are written, and shows a command as its row does', () => {
    const writing = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      { type: 'assistant-tool', index: 0, toolCallId: 'a', name: 'bash' },
    ])
    expect(title(writing)).toEqual({ text: 'Running a command', mono: false })
    expect(title(apply([described('a', 'bash', { command: 'ls -la' }, 0)], writing))).toEqual({ text: 'ls -la', mono: true })
  })

  it('is the thought being written, and "Thought" while pi decides what comes after it', () => {
    const thinking = apply([
      { type: 'run-start' },
      { type: 'assistant-start' },
      { type: 'assistant-delta', index: 0, kind: 'thinking', delta: 'hm' },
    ])
    expect(title(thinking)).toEqual({ text: 'Thinking…', mono: false })
    const ended = apply(
      [{ type: 'assistant-end', blocks: [{ kind: 'thinking', text: 'hm' }], stopReason: 'stop', outputTokens: 1 }],
      thinking,
    )
    expect(title(ended)).toEqual({ text: 'Thought', mono: false })
  })
})

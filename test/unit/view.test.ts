import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '../../src/shared/protocol.ts'
import { buildSegments, buildTurns } from '../../src/shared/segments.ts'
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

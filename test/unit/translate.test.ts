import { describe, expect, it } from 'vitest'
import type { SessionEntry } from '@earendil-works/pi-coding-agent'
import { branchOf, historyEvents } from '../../src/main/pi/history.ts'
import { type PiEvent, translate } from '../../src/main/pi/translate.ts'

const ui = (request: object) => translate({ type: 'extension_ui_request', id: 'u1', ...request } as PiEvent)

describe('extension UI requests', () => {
  it('strips terminal colors for display but returns the exact option values', () => {
    expect(ui({ method: 'select', title: '\x1b[33mRun it?\x1b[0m', options: ['\x1b[32mYes\x1b[0m', 'No'] })).toEqual([
      {
        type: 'dialog',
        dialog: {
          id: 'u1',
          method: 'select',
          title: 'Run it?',
          options: [
            { value: '\x1b[32mYes\x1b[0m', label: 'Yes' },
            { value: 'No', label: 'No' },
          ],
          timeoutMs: undefined,
        },
      },
    ])
  })

  it('clears a status that is removed or blank', () => {
    expect(ui({ method: 'setStatus', statusKey: 'plan' })).toEqual([{ type: 'status', key: 'plan', text: null }])
    expect(ui({ method: 'setStatus', statusKey: 'plan', statusText: ' \x1b[2m\x1b[0m ' })).toEqual([
      { type: 'status', key: 'plan', text: null },
    ])
  })

  it('places widgets and removes them', () => {
    expect(ui({ method: 'setWidget', widgetKey: 'w', widgetLines: ['a'], widgetPlacement: 'belowEditor' })).toEqual([
      { type: 'widget', key: 'w', lines: ['a'], placement: 'below' },
    ])
    expect(ui({ method: 'setWidget', widgetKey: 'w' })).toEqual([
      { type: 'widget', key: 'w', lines: null, placement: 'above' },
    ])
  })

  it('ignores requests it has no place for', () => {
    expect(ui({ method: 'setTitle', title: 'x' })).toEqual([])
  })
})

describe('other records', () => {
  it('ignores record types added by a newer pi', () => {
    expect(translate({ type: 'something_new' } as unknown as PiEvent)).toEqual([])
  })

  it('reports an extension that threw', () => {
    const events = translate({ type: 'extension_error', extensionPath: '/x.ts', event: 'tool_call', error: 'boom' })
    expect(events).toEqual([{ type: 'notice', level: 'warning', text: 'Extension error (tool_call): boom' }])
  })

  it('shows extension messages only when they are meant to be shown', () => {
    const message = (display: boolean) =>
      ({ type: 'message_start', message: { role: 'custom', customType: 'note', content: 'hi', display } }) as PiEvent
    expect(translate(message(true))).toEqual([{ type: 'custom', label: 'note', text: 'hi' }])
    expect(translate(message(false))).toEqual([])
  })
})

describe('history', () => {
  const entry = (id: string, parentId: string | null, rest: object) => ({ id, parentId, timestamp: '', ...rest }) as unknown as SessionEntry
  const said = (id: string, parentId: string | null, message: object) => entry(id, parentId, { type: 'message', message })

  it('follows the current branch of the session tree', () => {
    const entries = [
      said('a', null, { role: 'user', content: 'one' }),
      said('b', 'a', { role: 'user', content: 'abandoned' }),
      said('c', 'a', { role: 'user', content: 'two' }),
    ]
    expect(branchOf(entries, 'c').map((each) => each.id)).toEqual(['a', 'c'])
    expect(branchOf(entries, null)).toEqual([])
    // A damaged file whose entries point at each other still ends.
    expect(branchOf([said('x', 'y', {}), said('y', 'x', {})], 'x')).toHaveLength(2)
  })

  it('ends with the unfinished calls settled', () => {
    const branch = [
      said('a', null, { role: 'user', content: 'go', timestamp: 1 }),
      said('b', 'a', {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'sleep 9' } }],
        stopReason: 'aborted',
        usage: { output: 3 },
        timestamp: 2,
      }),
    ]
    expect(historyEvents(branch).map((event) => event.type)).toEqual(['user', 'assistant-start', 'assistant-end', 'run-end'])
    // Saved messages keep the time they were said.
    expect(historyEvents(branch)).toMatchObject([{ at: 1 }, {}, { at: 2 }, {}])
  })

  it('shows compaction, extension messages and commands typed in the terminal', () => {
    const branch = [
      entry('a', null, { type: 'compaction', summary: 'earlier' }),
      entry('b', 'a', { type: 'custom_message', customType: 'note', content: 'hi', display: true }),
      entry('c', 'b', { type: 'custom_message', customType: 'note', content: 'hidden', display: false }),
      entry('d', 'c', { type: 'model_change', provider: 'mock', modelId: 'mock-model' }),
      said('e', 'd', { role: 'bashExecution', command: 'ls', output: 'notes.txt' }),
    ]
    expect(historyEvents(branch)).toEqual([
      { type: 'compaction', phase: 'end' },
      { type: 'custom', label: 'note', text: 'hi' },
      { type: 'custom', label: 'bash', text: '````\n$ ls\nnotes.txt\n````' },
      { type: 'run-end', aborted: false },
    ])
  })
})

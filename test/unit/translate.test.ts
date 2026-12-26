import { describe, expect, it } from 'vitest'
import { historyEvents } from '../../src/main/pi/history.ts'
import { type AgentMessage, type PiEvent, translate } from '../../src/main/pi/translate.ts'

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
  it('ends with the unfinished calls settled', () => {
    const messages = [
      { role: 'user', content: 'go', timestamp: 1 },
      {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'sleep 9' } }],
        stopReason: 'aborted',
        usage: { output: 3 },
      },
    ] as unknown as AgentMessage[]
    expect(historyEvents(messages).map((event) => event.type)).toEqual([
      'user',
      'assistant-start',
      'assistant-end',
      'run-end',
    ])
  })
})

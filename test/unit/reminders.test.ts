import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Reminder, Reminders } from '../../src/main/reminders.ts'
import { APP_ID, launchArgs, targetOf, toastXml } from '../../src/main/toast.ts'
import type { Dialog, SessionEvent, SessionInfo } from '../../src/shared/protocol.ts'

const info = (sessionName: string | null, sessionFile = '/sessions/a.jsonl'): SessionEvent => ({
  type: 'info',
  info: { sessionName, sessionFile } as SessionInfo,
})
const project = (dir: string): SessionEvent => ({ type: 'project', dir })
const answer = (stopReason: 'stop' | 'error'): SessionEvent => ({ type: 'assistant-end', blocks: [], stopReason, outputTokens: 1 })
const settled = (aborted = false): SessionEvent => ({ type: 'run-end', aborted })
const ask = (id: string): SessionEvent => ({ type: 'dialog', dialog: { id, method: 'confirm', title: '', message: '' } as Dialog })

function watch() {
  const window = { focused: false, onScreen: 's1' as string | null }
  const shown: Reminder[] = []
  const withdrawn: string[] = []
  const reminders = new Reminders(
    {
      focused: () => window.focused,
      onScreen: () => window.onScreen,
      show: (reminder) => shown.push(reminder),
      withdraw: (key) => withdrawn.push(key),
    },
    'C:\\Users\\somebody',
  )
  const see = (...events: SessionEvent[]) => events.forEach((event) => reminders.see('s1', event))
  see(project('C:\\work\\orchard'), info(null))
  /** A run that takes this long and ends with these events. */
  const run = (ms: number, ...events: SessionEvent[]) => {
    see({ type: 'run-start' })
    vi.advanceTimersByTime(ms)
    see(...events)
  }
  return { reminders, window, shown, withdrawn, see, run, said: () => shown.map((each) => each.body) }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('reminders when a run ends', () => {
  it('speaks only of a run of a minute or more', () => {
    const { run, said } = watch()
    run(59_999, answer('stop'), settled())
    expect(said()).toEqual([])
    run(60_000, answer('stop'), settled())
    expect(said()).toEqual(['Done after 1m 0s'])
  })

  it('tells done, stopped by an error and aborted apart, by how the run ended', () => {
    const { run, said } = watch()
    run(61_000, answer('error'), settled())
    // An error that a retry got over.
    run(62_000, answer('error'), answer('stop'), settled())
    run(63_000, settled(true))
    expect(said()).toEqual(['Stopped with an error after 1m 1s', 'Done after 1m 2s', 'Aborted after 1m 3s'])
  })

  it('keeps quiet when the person pressed Stop, and only then', () => {
    const { run, said } = watch()
    run(90_000, { type: 'stopping' }, settled(true))
    expect(said()).toEqual([])
    run(90_000, settled(true))
    expect(said()).toEqual(['Aborted after 1m 30s'])
  })

  it('counts from the first start of a run, through retries and queued messages', () => {
    const { see, said } = watch()
    see({ type: 'run-start' })
    vi.advanceTimersByTime(40_000)
    see(answer('error'), { type: 'run-start' })
    vi.advanceTimersByTime(30_000)
    see(answer('stop'), settled())
    expect(said()).toEqual(['Done after 1m 10s'])
  })

  it('speaks of pi dying in the middle of a run, however short, and not of one that dies idle', () => {
    const { run, see, said } = watch()
    run(5000, { type: 'exit', code: 1, stderr: 'a secret' })
    see({ type: 'exit', code: 1, stderr: '' })
    expect(said()).toEqual(['Stopped with an error after 5s'])
  })

  it('forgets a run whose process was replaced or whose session was closed', () => {
    const { reminders, see, said } = watch()
    see({ type: 'run-start' })
    vi.advanceTimersByTime(70_000)
    see({ type: 'clear', scope: 'all' }, settled())
    see({ type: 'run-start' })
    reminders.forget('s1')
    vi.advanceTimersByTime(70_000)
    see(settled())
    expect(said()).toEqual([])
  })
})

describe('reminders for a question left waiting', () => {
  it('speaks of one that nobody answers within ten seconds', () => {
    const { see, said } = watch()
    see(ask('d1'))
    vi.advanceTimersByTime(9999)
    expect(said()).toEqual([])
    vi.advanceTimersByTime(1)
    expect(said()).toEqual(['Waiting for your answer'])
  })

  it('takes it back when the question is answered or goes away', () => {
    const { see, shown, withdrawn, said } = watch()
    see(ask('d1'))
    vi.advanceTimersByTime(9000)
    see({ type: 'dialog-gone', id: 'd1' })
    vi.advanceTimersByTime(9000)
    expect(said()).toEqual([])
    see(ask('d2'))
    vi.advanceTimersByTime(10_000)
    see({ type: 'dialog-gone', id: 'd2' })
    expect(withdrawn).toEqual([shown[0]!.key])
  })

  it('takes it back when pi exits', () => {
    const { see, shown, withdrawn, said } = watch()
    see({ type: 'run-start' }, ask('d1'))
    vi.advanceTimersByTime(12_000)
    see({ type: 'exit', code: 1, stderr: '' })
    expect(withdrawn).toEqual([shown[0]!.key])
    expect(said()).toEqual(['Waiting for your answer', 'Stopped with an error after 12s'])
  })
})

describe('who is told', () => {
  it('nobody who is looking at the session, decided when the reminder is due', () => {
    const { window, run, see, shown } = watch()
    window.focused = true
    run(70_000, settled())
    expect(shown).toEqual([])
    // Another session is on screen.
    window.onScreen = 's2'
    run(70_000, settled())
    // The window is behind another program's.
    window.onScreen = 's1'
    window.focused = false
    run(70_000, settled())
    expect(shown.map((each) => each.flash)).toEqual([false, true])
    // Left alone for eight seconds, looked at before the ten are up.
    see(ask('d1'))
    vi.advanceTimersByTime(8000)
    window.focused = true
    vi.advanceTimersByTime(5000)
    expect(shown).toHaveLength(2)
  })
})

describe('what a reminder says', () => {
  const title = (...events: SessionEvent[]) => {
    const { see, run, shown } = watch()
    see(...events)
    run(70_000, settled())
    return shown[0]!.title
  }

  it('names the session by the name it was given, else by its folder, with ~ for home', () => {
    expect(title()).toBe('orchard')
    expect(title(info('  Prune the\nold trees\u0007 '))).toBe('Prune the old trees')
    expect(title(info('x'.repeat(200)))).toHaveLength(80)
    expect(title(project('c:\\users\\somebody\\'))).toBe('~')
  })

  it('never takes anything that was said', () => {
    const said: SessionEvent = { type: 'user', text: 'the first message', images: [] }
    const { see, run, shown } = watch()
    see(said)
    run(70_000, answer('stop'), settled())
    expect(JSON.stringify(shown)).not.toContain('first message')
    expect(shown[0]).toMatchObject({ title: 'orchard', body: 'Done after 1m 10s', file: '/sessions/a.jsonl', session: 's1' })
  })
})

describe('the toast', () => {
  const target = { run: 'r1', session: 's1', file: 'C:\\Users\\a b\\x&type=action=1 "y" 果.jsonl' }

  it('brings back the session it was about when clicked', () => {
    expect(targetOf(launchArgs(target))).toEqual(target)
    // Electron reads these arguments for its own words, which the encoding cannot spell.
    expect(launchArgs(target)).not.toContain('type=')
    for (const other of ['', 'type=action&action=0', 'pincers=%', 'pincers=%7B%7D', 'pincers=null']) expect(targetOf(other)).toBeNull()
  })

  it('is XML whatever the title holds', () => {
    expect(toastXml('<a> & "b"', "c's", 'pincers=%22')).toBe(
      '<toast launch="pincers=%22"><visual><binding template="ToastGeneric">' +
        '<text>&lt;a&gt; &amp; &quot;b&quot;</text><text>c&apos;s</text></binding></visual></toast>',
    )
  })

  it('goes under the id the installer gives the shortcut', () => {
    const config = readFileSync(join(import.meta.dirname, '../../electron-builder.yml'), 'utf8')
    expect(/^appId: (.+)$/m.exec(config)?.[1]).toBe(APP_ID)
  })
})

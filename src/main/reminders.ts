/**
 * When a session wants the person: a long run has ended, an extension has been waiting for an answer, or
 * pi died in the middle of its work. Nothing here touches Electron: the window's side says what the person
 * can see, and shows what it is handed.
 */
import { folderName, formatElapsed } from '../shared/format.ts'
import type { SessionEvent } from '../shared/protocol.ts'
import { dirKey } from '../shared/sidebar.ts'

export const LONG_RUN_MS = 60_000
export const DIALOG_WAIT_MS = 10_000

export interface Reminder {
  /** Its own for each reminder, to take one back by. */
  key: string
  session: string
  /** The session file, to find the session again after Pincers has been closed. */
  file: string | null
  title: string
  body: string
  /** The window is not in front, so its taskbar button flashes too. */
  flash: boolean
}

export interface ReminderHost {
  /** The window is the one being used: in front and not minimised. */
  focused(): boolean
  /** The session the window shows. */
  onScreen(): string | null
  show(reminder: Reminder): void
  /** What a reminder asked for is no longer wanted. */
  withdraw(key: string): void
}

const RESULTS = { done: 'Done', error: 'Stopped with an error', aborted: 'Aborted' }

interface Watched {
  dir: string
  file: string | null
  /** A name someone gave the session. Never its first message. */
  name: string | null
  /** When the run under way began. */
  since: number | null
  /** The person pressed Stop during it. */
  stopped: boolean
  /** Its last message ended in an error. */
  failed: boolean
  /** Open dialogs: each with its timer, and the key of its reminder once one is shown. */
  dialogs: Map<string, { timer: ReturnType<typeof setTimeout>; key?: string }>
}

// Control characters have no place in a title, and most of them would make the toast's XML invalid.
const plain = (text: string | null): string =>
  [...(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ' ').trim()].slice(0, 80).join('')

export class Reminders {
  private sessions = new Map<string, Watched>()
  private count = 0

  constructor(
    private host: ReminderHost,
    private home: string,
  ) {}

  /** Everything a session reports, as it happens. */
  see(session: string, event: SessionEvent): void {
    const watched = this.watched(session)
    switch (event.type) {
      case 'project':
        watched.dir = event.dir
        watched.file = event.file ?? watched.file
        break
      case 'info':
        watched.name = event.info.sessionName
        watched.file = event.info.sessionFile ?? watched.file
        break
      case 'clear':
        // pi was started again: what the old process had under way is gone.
        if (event.scope === 'all') this.drop(watched)
        break
      case 'run-start':
        // A retry or a queued message starts pi again within the same run.
        if (watched.since === null) Object.assign(watched, { since: Date.now(), stopped: false, failed: false })
        break
      case 'stopping':
        watched.stopped = true
        break
      case 'assistant-end':
        watched.failed = event.stopReason === 'error'
        break
      case 'run-end': {
        const { since, stopped, failed } = watched
        watched.since = null
        if (since === null || stopped || Date.now() - since < LONG_RUN_MS) break
        // Aborted and not by the person: an extension did it, which they need to hear about.
        this.ended(session, watched, event.aborted ? 'aborted' : failed ? 'error' : 'done', since)
        break
      }
      case 'exit': {
        const { since } = watched
        this.drop(watched)
        if (since !== null) this.ended(session, watched, 'error', since)
        break
      }
      case 'dialog': {
        const { id } = event.dialog
        const timer = setTimeout(() => {
          const dialog = watched.dialogs.get(id)
          if (dialog) dialog.key = this.tell(session, watched, 'Waiting for your answer')
        }, DIALOG_WAIT_MS)
        watched.dialogs.set(id, { timer })
        break
      }
      case 'dialog-gone':
        this.answered(watched, event.id)
    }
  }

  /** A session that was closed. */
  forget(session: string): void {
    const watched = this.sessions.get(session)
    if (watched) this.drop(watched)
    this.sessions.delete(session)
  }

  clear(): void {
    for (const session of [...this.sessions.keys()]) this.forget(session)
  }

  private watched(session: string): Watched {
    let watched = this.sessions.get(session)
    if (!watched) {
      watched = { dir: '', file: null, name: null, since: null, stopped: false, failed: false, dialogs: new Map() }
      this.sessions.set(session, watched)
    }
    return watched
  }

  private drop(watched: Watched): void {
    watched.since = null
    for (const id of [...watched.dialogs.keys()]) this.answered(watched, id)
  }

  private answered(watched: Watched, id: string): void {
    const dialog = watched.dialogs.get(id)
    if (!dialog) return
    clearTimeout(dialog.timer)
    if (dialog.key) this.host.withdraw(dialog.key)
    watched.dialogs.delete(id)
  }

  private ended(session: string, watched: Watched, result: keyof typeof RESULTS, since: number): void {
    this.tell(session, watched, `${RESULTS[result]} after ${formatElapsed(Date.now() - since)}`)
  }

  /** Shows it, unless the person is looking at that session right now. Returns the key if it was shown. */
  private tell(session: string, watched: Watched, body: string): string | undefined {
    const focused = this.host.focused()
    if (focused && this.host.onScreen() === session) return undefined
    const key = `${session}:${++this.count}`
    const home = dirKey(watched.dir) === dirKey(this.home)
    const title = plain(watched.name) || (home ? '~' : folderName(watched.dir))
    this.host.show({ key, session, file: watched.file, title, body, flash: !focused })
    return key
  }
}

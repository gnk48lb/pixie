/**
 * Puts reminders on screen: the system's notifications, which on Windows are toasts, and the flashing of
 * the taskbar button. Takes the clicks back too.
 */
import { join } from 'node:path'
import { app, type BrowserWindow, Notification } from 'electron'
import { logLine } from './log.ts'
import type { Reminder } from './reminders.ts'
import { APP_ID, launchArgs, targetOf, toastXml, type ToastTarget } from './toast.ts'

// Fixed for the installed app, so that a click on a toast still finds it after it has been closed. Windows
// keeps it with the Start menu shortcut and in the registry under HKCU.
const TOAST_CLSID = '{A220A55E-74FD-4ADF-9515-2AF6D7199A10}'
/** A Notification that is collected stops answering clicks, so the recent ones are held on to. */
const KEPT = 50

/** Has to come before the first window and the first notification. */
export function identify(): void {
  if (process.platform !== 'win32') return
  // A run from the sources is another program to Windows, and must not take the installed one's toasts over.
  app.setAppUserModelId(app.isPackaged ? APP_ID : `${APP_ID}.dev`)
  if (app.isPackaged) app.setToastActivatorCLSID(TOAST_CLSID)
}

export class Notifier {
  private shown = new Map<string, Notification>()

  constructor(
    private window: BrowserWindow,
    private opened: (target: ToastTarget) => void,
  ) {
    window.on('focus', () => window.flashFrame(false))
    if (process.platform !== 'win32') return
    // A click on a toast that has no Notification any more, such as one from before Pincers was last closed.
    Notification.handleActivation((details) => {
      const target = targetOf(details.arguments)
      if (target) opened(target)
    })
    // The first look at notifications is what lets Windows start Pincers for such a click.
    Notification.isSupported()
  }

  show({ key, title, body, flash }: Reminder, target: ToastTarget): void {
    if (flash) this.window.flashFrame(true)
    if (!Notification.isSupported()) return
    const xml = process.platform === 'win32' ? toastXml(title, body, launchArgs(target)) : undefined
    const toast = new Notification({ title, body, toastXml: xml })
    toast.on('click', () => this.opened(target))
    toast.on('failed', (_event, error) => logLine(join(app.getPath('userData'), 'pincers.log'), `toast failed: ${error}`))
    this.shown.set(key, toast)
    if (this.shown.size > KEPT) this.shown.delete(this.shown.keys().next().value!)
    toast.show()
  }

  /** Takes a toast off the screen and out of the notification centre. */
  withdraw(key: string): void {
    this.shown.get(key)?.close()
    this.shown.delete(key)
  }
}

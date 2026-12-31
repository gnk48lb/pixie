/** A reminder as Windows takes it: what the toast says, and what a click on it brings back. */

/** The id Windows files the toasts under. The installer gives its Start menu shortcut the same one. */
export const APP_ID = 'io.github.gnk48lb.pincers'

/** The session a toast is about. `run` tells apart the runs of Pincers, whose session ids start over. */
export interface ToastTarget {
  run: string
  session: string
  file: string | null
}

const PREFIX = 'pincers='

/** Encoded whole: Electron reads `key=value` pairs out of these, and a path could look like one. */
export const launchArgs = (target: ToastTarget): string => PREFIX + encodeURIComponent(JSON.stringify(target))

export function targetOf(args: string): ToastTarget | null {
  if (!args.startsWith(PREFIX)) return null
  try {
    const { run, session, file } = JSON.parse(decodeURIComponent(args.slice(PREFIX.length))) as ToastTarget
    const usable = typeof run === 'string' && typeof session === 'string' && (file === null || typeof file === 'string')
    return usable ? { run, session, file } : null
  } catch {
    return null
  }
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
const escape = (text: string) => text.replace(/[&<>"']/g, (character) => ENTITIES[character]!)

/** Written out here because Electron's own toast has no launch argument, so a click cannot say which it was. */
export const toastXml = (title: string, body: string, launch: string): string =>
  `<toast launch="${escape(launch)}"><visual><binding template="ToastGeneric">` +
  `<text>${escape(title)}</text><text>${escape(body)}</text></binding></visual></toast>`

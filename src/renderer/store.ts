/** The one view of the running session, fed by backend events. */
import { useSyncExternalStore } from 'react'
import { initialView, reduce, type View, type ViewEvent } from '../shared/view.ts'

let view: View = initialView
const listeners = new Set<() => void>()

export function dispatch(events: ViewEvent[]): void {
  for (const event of events) view = reduce(view, event)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useView = (): View => useSyncExternalStore(subscribe, () => view)

window.pixie.onEvents(dispatch)

/** For failures of the UI's own calls, which no backend event reports. */
export function reportError(error: unknown): void {
  const text = error instanceof Error ? error.message : String(error)
  // Electron prefixes errors thrown across IPC with the channel name.
  dispatch([{ type: 'notice', level: 'error', text: text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }])
}

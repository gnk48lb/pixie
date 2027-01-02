/** The views of the open sessions, fed by backend events, and which one is on screen. */
import { createContext, useCallback, useContext, useState, useSyncExternalStore } from 'react'
import type { OpenResult, SavedSession, SessionBatch, Settings, ShowRequest } from '../shared/protocol.ts'
import { dirKey } from '../shared/sidebar.ts'
import { initialView, reduce, type View, type ViewEvent } from '../shared/view.ts'

export interface Workspace {
  /** The open sessions, in the order they were opened. */
  views: ReadonlyMap<string, View>
  active: string | null
  saved: SavedSession[]
  /** Holds the notices that belong to no session. */
  shell: View
  /** A folder is being opened. */
  opening: boolean
  /** The settings page is over the conversation. */
  settings: boolean
  /** What is set on that page; null until the start has said. */
  prefs: Settings | null
}

let state: Workspace = { views: new Map(), active: null, saved: [], shell: initialView, opening: false, settings: false, prefs: null }
const listeners = new Set<() => void>()

function update(change: Partial<Workspace>): void {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useWorkspace = (): Workspace => useSyncExternalStore(subscribe, () => state)

export const activeView = ({ views, active }: Workspace): View => (active && views.get(active)) || initialView

/** The session the components below are showing. */
export const SessionContext = createContext('')
export const useSession = (): string => useContext(SessionContext)

function receive(batches: SessionBatch[]): void {
  const views = new Map(state.views)
  let ran = false
  for (const { session, events } of batches) {
    let view = views.get(session) ?? initialView
    for (const event of events) {
      view = reduce(view, event)
      if (event.type === 'run-end') ran = true
    }
    views.set(session, view)
  }
  update({ views })
  // A finished run is what changes the saved list.
  if (ran) refreshSaved()
}

window.pincers.onEvents(receive)

export function showPrefs(prefs: Settings): void {
  update({ prefs })
}

window.pincers.onSettings(showPrefs)

/** Changes one view from the UI side, such as dismissing a notice; no session means the shell's. */
export function dispatch(session: string | null, events: ViewEvent[]): void {
  const target = session ? state.views.get(session) : state.shell
  if (!target) return
  const view = events.reduce(reduce, target)
  update(session ? { views: new Map(state.views).set(session, view) } : { shell: view })
}

/** For failures of the UI's own calls, which no backend event reports. */
export function reportError(error: unknown): void {
  const text = error instanceof Error ? error.message : String(error)
  // Electron prefixes errors thrown across IPC with the channel name.
  dispatch(null, [{ type: 'notice', level: 'error', text: text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }])
}

export function activate(session: string | null): void {
  update({ active: session, settings: false })
  void window.pincers.activate(session).catch(reportError)
}

export function openSettings(): void {
  update({ settings: true })
}

export function closeSettings(): void {
  if (state.settings) update({ settings: false })
}

export async function exportSession(file: string): Promise<void> {
  try {
    const result = await window.pincers.exportSession(file)
    if (!result.ok) {
      if (result.error) reportError(result.error)
    } else dispatch(null, [{ type: 'notice', level: 'info', text: `Exported to\n${result.path}`, file: result.path }])
  } catch (error) {
    reportError(error)
  }
}

let listing = false
let listAgain = false
let listedAt = 0

export function refreshSaved(): void {
  if (listing) {
    listAgain = true
    return
  }
  listing = true
  listedAt = Date.now()
  window.pincers
    .listSessions()
    .then((saved) => update({ saved }), reportError)
    .finally(() => {
      listing = false
      if (listAgain) {
        listAgain = false
        refreshSaved()
      }
    })
}

// Sessions can be added from a terminal while Pincers is in the background. Listing reads every
// session file, so coming back and forth does not repeat it each time.
window.addEventListener('focus', () => {
  if (Date.now() - listedAt > 10_000) refreshSaved()
})

/** The answer to opening a session comes a frame before its first events do. */
function arrived(session: string): Promise<void> {
  if (state.views.has(session)) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = subscribe(() => {
      if (!state.views.has(session)) return
      stop()
      resolve()
    })
  })
}

async function show(request: Promise<OpenResult>): Promise<boolean> {
  const result = await request
  if (result.ok) {
    // Switching before there is anything to show would put the start screen up for that frame.
    await arrived(result.session)
    activate(result.session)
  } else if (result.error) reportError(result.error)
  return result.ok
}

export async function openSaved(file: string): Promise<void> {
  const shown = await show(window.pincers.openSaved(file)).catch(reportError)
  // The list may be an old one, with a session that is gone.
  if (!shown) refreshSaved()
}

/** To the session a clicked reminder was about, opening it again if need be. */
export function showSession({ session, file }: ShowRequest): void {
  if (session && state.views.has(session)) activate(session)
  else if (file) void openSaved(file)
}

window.pincers.onShow(showSession)

/** Shows the last list while the sessions are being listed. */
export function showCached(saved: SavedSession[]): void {
  if (state.saved.length === 0) update({ saved })
}

export async function deleteSession(file: string): Promise<void> {
  try {
    const closed = await window.pincers.deleteSession(file)
    const dir = activeView(state).projectDir
    const onScreen = state.active !== null && closed.includes(state.active)
    const views = new Map(state.views)
    for (const id of closed) views.delete(id)
    update({ views, saved: state.saved.filter((each) => each.file !== file), ...(onScreen && { active: null }) })
    // In place of the deleted conversation comes an empty one in the same folder.
    if (onScreen && dir) await openFolder(dir)
  } catch (error) {
    reportError(error)
  }
  refreshSaved()
}

export function focusComposer(): void {
  document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.focus()
}

let openingFolder = false

/** Starts a session in `dir`, asking for a folder when none is given. */
export async function openFolder(dir?: string): Promise<void> {
  // A double click must not start two.
  if (openingFolder) return
  openingFolder = true
  try {
    const target = dir ?? (await window.pincers.pickFolder())
    if (!target) return
    update({ opening: true })
    await show(window.pincers.openProject(target))
  } catch (error) {
    reportError(error)
  } finally {
    openingFolder = false
    update({ opening: false })
  }
}

/** A new session in `dir`, by default the folder on screen. */
export function newSession(dir?: string): void {
  const view = activeView(state)
  const here = view.projectDir
  const target = dir ?? here
  if (!target) void openFolder()
  // One that nothing was said in is already new.
  else if (here && dirKey(here) === dirKey(target) && view.items.length === 0 && !view.loading && !view.exit) {
    closeSettings()
    // Behind the settings page nothing can take the focus until the page is gone.
    requestAnimationFrame(focusComposer)
  } else void openFolder(target)
}

const kept = new Map<string, unknown>()

/**
 * State that outlives its component, for what a person typed into a session and left there.
 * Updates are stored at once, so they also count when the component is already gone.
 */
export function useKept<T>(key: string, initial: T): [T, (next: T | ((current: T) => T)) => void] {
  const read = (): T => (kept.has(key) ? (kept.get(key) as T) : initial)
  const [, render] = useState(0)
  const set = useCallback(
    (next: T | ((current: T) => T)) => {
      kept.set(key, typeof next === 'function' ? (next as (current: T) => T)(read()) : next)
      render((count) => count + 1)
    },
    [key],
  )
  return [read(), set]
}

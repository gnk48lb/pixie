/** What the session list shows: the sessions open now and the ones pi has saved, grouped by folder. */
import { folderName } from './format.ts'
import type { SavedSession } from './protocol.ts'
import type { View } from './view.ts'

export interface Row {
  key: string
  title: string
  /** Time of the last message; null for a session nothing has been saved of yet. */
  modified: number | null
  state: 'idle' | 'running' | 'waiting' | 'failed'
  /** Set for an open session, which is switched to. A saved one is opened by `file`. */
  session: string | null
  file: string | null
  /** It is in pi's list, so its file is there to delete. */
  deletable: boolean
}

export interface Group {
  /** The folder as compared, the same however its path is written. */
  key: string
  dir: string
  name: string
  rows: Row[]
}

/** Windows paths ignore case. */
export function dirKey(dir: string): string {
  const trimmed = dir.replace(/(?<=.)[\\/]+$/, '')
  return /^([a-z]:|\\\\)/i.test(trimmed) ? trimmed.toLowerCase() : trimmed
}

/** pi takes a moment to report it; until then a saved session is known by the file it was opened from. */
export const fileOf = (view: View): string | null => view.info?.sessionFile ?? view.file

function stateOf(view: View): Row['state'] {
  if (view.exit) return 'failed'
  if (view.dialogs.length > 0) return 'waiting'
  return view.running || view.compacting ? 'running' : 'idle'
}

/** The first thing said, on one line. */
export function firstMessage(view: View): string | null {
  const item = view.items.find((each) => each.kind === 'user')
  return item?.kind === 'user' ? item.text.replace(/\s+/g, ' ').trim().slice(0, 120) || null : null
}

/**
 * Everything the list takes from the open sessions, in one string. While a reply streams in, this
 * stays the same and the list, which may be long, is left alone.
 */
export function openSummary(open: ReadonlyMap<string, View>): string {
  return JSON.stringify(
    [...open].map(([session, view]) => [
      session,
      view.projectDir,
      fileOf(view),
      view.info?.sessionName,
      stateOf(view),
      firstMessage(view),
      view.items.length === 0,
      view.loading,
    ]),
  )
}

export function sidebarGroups(
  saved: SavedSession[],
  open: ReadonlyMap<string, View>,
  active: string | null,
  query = '',
): Group[] {
  const byFile = new Map(saved.map((each) => [each.file, each]))
  const rows: (Row & { dir: string })[] = []
  const shown = new Set<string>()
  for (const [session, view] of open) {
    if (!view.projectDir) continue
    const file = fileOf(view)
    const stored = file ? byFile.get(file) : undefined
    const state = stateOf(view)
    // A new session that was left without a word is not worth a row.
    if (session !== active && !stored && view.items.length === 0 && state === 'idle' && !view.loading) continue
    if (stored) shown.add(stored.file)
    rows.push({
      key: session,
      title: view.info?.sessionName ?? stored?.title ?? firstMessage(view) ?? 'New session',
      modified: stored?.modified ?? null,
      state,
      session,
      file,
      deletable: stored !== undefined,
      dir: view.projectDir,
    })
  }
  for (const each of saved) {
    if (shown.has(each.file)) continue
    rows.push({ key: each.file, title: each.title, modified: each.modified, state: 'idle', session: null, file: each.file, deletable: true, dir: each.dir })
  }

  const newestFirst = (a: Row, b: Row) => (b.modified ?? Infinity) - (a.modified ?? Infinity) || 0
  const wanted = query.trim().toLowerCase()
  const groups = new Map<string, Group>()
  for (const { dir, ...row } of rows.sort(newestFirst)) {
    const name = folderName(dir)
    if (wanted && !`${row.title} ${name}`.toLowerCase().includes(wanted)) continue
    const key = dirKey(dir)
    const group = groups.get(key) ?? { key, dir, name, rows: [] }
    group.rows.push(row)
    groups.set(key, group)
  }
  // Rows were added newest first, so the groups already come in the order of their newest session.
  return [...groups.values()]
}

/** What a folded folder still shows: the session on screen, and any that is at work or stopped. */
export function foldedRows(rows: Row[], active: string | null): Row[] {
  return rows.filter((row) => row.state !== 'idle' || (row.session !== null && row.session === active))
}

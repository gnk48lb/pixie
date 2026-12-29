/** The session list: every saved and open session, by folder. */
import { memo, type MouseEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { formatAge } from '../../shared/format.ts'
import { type Group, openSummary, type Row, sidebarGroups } from '../../shared/sidebar.ts'
import { activate, deleteSession, newSession, openSaved, type Workspace } from '../store.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { FolderIcon, MoreIcon, PlusIcon, SearchIcon } from './icons.tsx'
import { RowMenu } from './RowMenu.tsx'
import { SIDEBAR_WIDTH } from './TitleBar.tsx'

/** Counts half minutes, because ages move on by themselves. */
function useTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((count) => count + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  return tick
}

const busy = (row: Row) => row.state === 'running' || row.state === 'waiting'

function State({ row, now }: { row: Row; now: number }) {
  if (row.state === 'running') {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" role="img" aria-label="Running">
        <circle cx="8" cy="8" r="6" stroke="#3d3c39" strokeWidth="2" />
        <path className="spinner" d="M8 2a6 6 0 0 1 6 6" stroke="#5b9cf0" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  if (row.state === 'waiting') return <span role="img" aria-label="Waiting for your answer" title="Waiting for your answer" className="size-2 rounded-full bg-warn" />
  if (row.state === 'failed') return <span role="img" aria-label="Stopped" title="pi stopped" className="size-2 rounded-full bg-remove" />
  return <span className="text-[12.5px] text-faint">{row.modified === null ? '' : formatAge(now - row.modified)}</span>
}

type OpenMenu = (row: Row, x: number, y: number) => void

function SessionRow({ row, current, now, onMenu }: { row: Row; current: boolean; now: number; onMenu: OpenMenu }) {
  const atPointer = (event: MouseEvent) => {
    if (!row.deletable) return
    event.preventDefault()
    onMenu(row, event.clientX, event.clientY)
  }
  // A row at work keeps its mark in view; its menu is still on the right mouse button.
  const button = row.deletable && !busy(row)
  return (
    // Rows out of view are not laid out, however many there are.
    <li className="group relative [contain-intrinsic-height:32px] [content-visibility:auto]" onContextMenu={atPointer}>
      <button
        aria-current={current ? 'page' : undefined}
        title={row.title}
        onClick={() => (row.session ? activate(row.session) : void openSaved(row.file!))}
        className={`flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left whitespace-nowrap ${current ? 'bg-[#262625] text-bright' : 'text-soft group-hover:bg-hover'}`}
      >
        <span className="min-w-0 flex-1 truncate">{row.title}</span>
        <span className={`flex shrink-0 items-center ${button ? 'group-focus-within:invisible group-hover:invisible' : ''}`}>
          <State row={row} now={now} />
        </span>
      </button>
      {button && (
        <button
          aria-label="Session options"
          title="Options"
          aria-haspopup="menu"
          onClick={(event) => {
            const at = event.currentTarget.getBoundingClientRect()
            onMenu(row, at.left, at.bottom + 4)
          }}
          className="absolute top-1 right-1.5 flex size-6 items-center justify-center rounded-md text-faint opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-[#3a3a38] hover:text-fg"
        >
          <MoreIcon />
        </button>
      )}
    </li>
  )
}

interface ListProps {
  groups: Group[]
  active: string | null
  now: number
  onMenu: OpenMenu
}

const SessionList = memo(function SessionList({ groups, active, now, onMenu }: ListProps) {
  return groups.map((group) => (
    <section key={group.dir} aria-label={group.name}>
      <h2 title={group.dir} className="flex items-center gap-[7px] px-2.5 pt-3.5 pb-1 text-[13px] text-faint">
        <FolderIcon />
        <span className="min-w-0 truncate">{group.name}</span>
      </h2>
      <ul>
        {group.rows.map((row) => (
          <SessionRow key={row.key} row={row} current={row.session !== null && row.session === active} now={now} onMenu={onMenu} />
        ))}
      </ul>
    </section>
  ))
})

export function Sidebar({ workspace, piVersion }: { workspace: Workspace; piVersion: string | undefined }) {
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<{ row: Row; x: number; y: number } | null>(null)
  const [doomed, setDoomed] = useState<Row | null>(null)
  const { saved, views, active } = workspace
  const summary = openSummary(views)
  // `views` changes with every word of a reply; what the list shows of it is in `summary`.
  const groups = useMemo(() => sidebarGroups(saved, views, active, query), [saved, summary, active, query])
  const tick = useTick()
  const now = useMemo(() => Date.now(), [tick, groups])
  const onMenu = useCallback((row: Row, x: number, y: number) => setMenu({ row, x, y }), [])
  const closeMenu = useCallback(() => setMenu(null), [])

  return (
    <nav aria-label="Sessions" className="flex min-h-0 shrink-0 flex-col border-r border-[#262625] bg-[#111110] px-2 pt-1.5 pb-2 text-[14px]" style={{ width: SIDEBAR_WIDTH }}>
      <button onClick={newSession} className="flex h-9 shrink-0 items-center gap-[9px] rounded-[10px] bg-[#232322] px-2.5 text-bright hover:bg-hover">
        <PlusIcon />
        New session
      </button>
      <label className="mt-2 flex h-8 shrink-0 items-center gap-2 rounded-[9px] border border-line px-2.5 text-faint focus-within:border-line-strong">
        <SearchIcon />
        <input
          type="search"
          aria-label="Search sessions"
          placeholder="Search sessions"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-faint"
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SessionList groups={groups} active={active} now={now} onMenu={onMenu} />
      </div>
      {piVersion && <p className="shrink-0 border-t border-[#262625] px-2.5 pt-2 text-[13px] text-faint">pi {piVersion} · bundled</p>}
      {menu && (
        <RowMenu
          x={menu.x}
          y={menu.y}
          busy={busy(menu.row)}
          onClose={closeMenu}
          onDelete={() => {
            setDoomed(menu.row)
            setMenu(null)
          }}
        />
      )}
      {doomed && (
        <ConfirmDialog
          title="Delete session?"
          action="Delete"
          onCancel={() => setDoomed(null)}
          onConfirm={() => {
            setDoomed(null)
            void deleteSession(doomed.file!)
          }}
        >
          “{doomed.title}” will be permanently deleted. This can’t be undone.
        </ConfirmDialog>
      )}
    </nav>
  )
}

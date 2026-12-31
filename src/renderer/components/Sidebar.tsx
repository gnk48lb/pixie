/** The session list: every saved and open session, by folder. */
import { memo, type MouseEvent, useCallback, useMemo, useState } from 'react'
import { formatAge } from '../../shared/format.ts'
import { foldedRows, type Group, openSummary, type Row, sidebarGroups } from '../../shared/sidebar.ts'
import { activate, deleteSession, exportSession, newSession, openSaved, openSettings, type Workspace } from '../store.ts'
import { useHalfMinute } from '../useNow.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { ChevronDown, ChevronRight, GearIcon, MoreIcon, PlusIcon, SearchIcon } from './icons.tsx'
import { RowMenu } from './RowMenu.tsx'
import { SIDEBAR_WIDTH } from './TitleBar.tsx'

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

const FOLDED = 'folded-folders'

/** The folders folded away, remembered between starts. */
function useFolded(): [ReadonlySet<string>, (key: string) => void] {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(FOLDED) ?? '[]')
      return new Set(Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : [])
    } catch {
      return new Set()
    }
  })
  const toggle = useCallback((key: string) => {
    setFolded((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      try {
        localStorage.setItem(FOLDED, JSON.stringify([...next]))
      } catch {
        // Then the folders stay folded until the window closes.
      }
      return next
    })
  }, [])
  return [folded, toggle]
}

interface FolderProps {
  group: Group
  folded: boolean
  /** Not while searching, which looks into every folder. */
  foldable: boolean
  onFold: (key: string) => void
  active: string | null
  now: number
  onMenu: OpenMenu
}

function Folder({ group, folded, foldable, onFold, active, now, onMenu }: FolderProps) {
  const rows = folded ? foldedRows(group.rows, active) : group.rows
  return (
    <section aria-label={group.name} className="pt-2">
      <div className="group/folder flex h-8 items-center text-faint">
        <h2 className="h-full min-w-0 flex-1">
          <button
            title={group.dir}
            aria-expanded={!folded}
            disabled={!foldable}
            onClick={() => onFold(group.key)}
            className="flex size-full items-center gap-1 px-2.5 text-left group-hover/folder:text-fg"
          >
            <span className="min-w-0 truncate">{group.name}</span>
            {foldable && (
              // Which way it is shows while folded; an open folder keeps it for the pointer and the keyboard.
              <span className={`flex ${folded ? '' : 'opacity-0 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100'}`}>
                {folded ? <ChevronRight /> : <ChevronDown />}
              </span>
            )}
          </button>
        </h2>
        <button
          aria-label={`New session in ${group.name}`}
          title="New session in this folder"
          onClick={() => newSession(group.dir)}
          className="mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-hover hover:text-fg"
        >
          <PlusIcon />
        </button>
      </div>
      <ul>
        {rows.map((row) => (
          <SessionRow key={row.key} row={row} current={row.session !== null && row.session === active} now={now} onMenu={onMenu} />
        ))}
      </ul>
    </section>
  )
}

interface ListProps {
  groups: Group[]
  searching: boolean
  active: string | null
  now: number
  onMenu: OpenMenu
}

const SessionList = memo(function SessionList({ groups, searching, active, now, onMenu }: ListProps) {
  const [folded, fold] = useFolded()
  return groups.map((group) => (
    <Folder
      key={group.key}
      group={group}
      folded={!searching && folded.has(group.key)}
      foldable={!searching}
      onFold={fold}
      active={active}
      now={now}
      onMenu={onMenu}
    />
  ))
})

export function Sidebar({ workspace, piVersion }: { workspace: Workspace; piVersion: string | undefined }) {
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<{ row: Row; x: number; y: number } | null>(null)
  const [doomed, setDoomed] = useState<Row | null>(null)
  const { saved, views, active, settings } = workspace
  const summary = openSummary(views)
  // `views` changes with every word of a reply; what the list shows of it is in `summary`.
  const groups = useMemo(() => sidebarGroups(saved, views, active, query), [saved, summary, active, query])
  const halfMinute = useHalfMinute()
  const now = useMemo(() => Date.now(), [halfMinute, groups])
  const onMenu = useCallback((row: Row, x: number, y: number) => setMenu({ row, x, y }), [])
  const closeMenu = useCallback(() => setMenu(null), [])

  return (
    <nav aria-label="Sessions" className="flex min-h-0 shrink-0 flex-col border-r border-[#262625] bg-[#111110] px-2 pt-1.5 pb-2 text-[14px]" style={{ width: SIDEBAR_WIDTH }}>
      <button onClick={() => newSession()} className="flex h-9 shrink-0 items-center gap-[9px] rounded-[10px] bg-[#232322] px-2.5 text-bright hover:bg-hover">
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
        <SessionList groups={groups} searching={query.trim() !== ''} active={active} now={now} onMenu={onMenu} />
      </div>
      <div className="flex shrink-0 items-center border-t border-[#262625] pt-1.5 pl-2.5">
        <span className="min-w-0 flex-1 truncate text-[13px] text-faint">{piVersion && `pi ${piVersion} · bundled`}</span>
        <button
          aria-label="Settings"
          title="Settings (Ctrl+,)"
          aria-pressed={settings}
          onClick={openSettings}
          className={`mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-hover hover:text-fg ${settings ? 'bg-hover text-fg' : 'text-faint'}`}
        >
          <GearIcon />
        </button>
      </div>
      {menu && (
        <RowMenu
          x={menu.x}
          y={menu.y}
          busy={busy(menu.row)}
          onClose={closeMenu}
          onExport={() => {
            setMenu(null)
            void exportSession(menu.row.file!)
          }}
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

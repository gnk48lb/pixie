/** The session list: every saved and open session, by folder. */
import { useEffect, useState } from 'react'
import { formatAge } from '../../shared/format.ts'
import { type Row, sidebarGroups } from '../../shared/sidebar.ts'
import { activate, newSession, openSaved, type Workspace } from '../store.ts'
import { FolderIcon, PlusIcon, SearchIcon } from './icons.tsx'
import { SIDEBAR_WIDTH } from './TitleBar.tsx'

/** The time of this render. Renders again now and then, because ages move on by themselves. */
function useAges(): number {
  const [, again] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => again((count) => count + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  return Date.now()
}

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

export function Sidebar({ workspace, piVersion }: { workspace: Workspace; piVersion: string | undefined }) {
  const [query, setQuery] = useState('')
  const now = useAges()
  const groups = sidebarGroups(workspace.saved, workspace.views, workspace.active, query)

  return (
    <nav aria-label="Sessions" className="flex min-h-0 shrink-0 flex-col border-r border-[#262625] bg-[#111110] px-2 pt-1.5 pb-2 text-[14.5px]" style={{ width: SIDEBAR_WIDTH }}>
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
        {groups.map((group) => (
          <section key={group.dir} aria-label={group.name}>
            <h2 title={group.dir} className="flex items-center gap-[7px] px-2.5 pt-3.5 pb-1 text-[13px] text-faint">
              <FolderIcon />
              <span className="min-w-0 truncate">{group.name}</span>
            </h2>
            <ul>
              {group.rows.map((row) => {
                const current = row.session !== null && row.session === workspace.active
                return (
                  <li key={row.key}>
                    <button
                      aria-current={current ? 'page' : undefined}
                      title={row.title}
                      onClick={() => (row.session ? activate(row.session) : void openSaved(row.file!))}
                      className={`flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left whitespace-nowrap ${current ? 'bg-[#262625] text-bright' : 'text-soft hover:bg-hover'}`}
                    >
                      <span className="min-w-0 flex-1 truncate">{row.title}</span>
                      <State row={row} now={now} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {piVersion && <p className="shrink-0 border-t border-[#262625] px-2.5 pt-2 text-[13px] text-faint">pi {piVersion} · bundled</p>}
    </nav>
  )
}

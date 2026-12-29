/** The files that differ from the last commit, beside the conversation. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangedFile, Changes } from '../../shared/protocol.ts'
import { reportError, useKept } from '../store.ts'
import { useDragSize } from '../useDragSize.ts'
import { DiffRows } from './DiffRows.tsx'
import { ChevronDown, ChevronRight, CloseIcon, RefreshIcon } from './icons.tsx'

/** Files start open until this many lines are showing; a bigger one is opened by hand. */
const OPEN_FILE = 400
const OPEN_TOTAL = 1500

/** Reads the changes, one request at a time: asking during one asks again when it is done. */
function useChanges(session: string): [Changes | null, () => void] {
  const [changes, setChanges] = useState<Changes | null>(null)
  const reading = useRef({ now: false, again: false })
  const load = useCallback(() => {
    const state = reading.current
    if (state.now) {
      state.again = true
      return
    }
    state.now = true
    window.pincers
      .changes(session)
      .then(setChanges, reportError)
      .finally(() => {
        state.now = false
        if (!state.again) return
        state.again = false
        load()
      })
  }, [session])
  return [changes, load]
}

/** Reads again when something may have written to the folder. */
function useRefresh(load: () => void, revision: string): void {
  // A moment's delay gathers calls that finish together.
  useEffect(() => {
    const timer = setTimeout(load, 150)
    return () => clearTimeout(timer)
  }, [load, revision])
  useEffect(() => {
    // A commit typed into the terminal shows once its output has stopped.
    let timer = 0
    const stop = window.pincers.onTerminal(() => {
      clearTimeout(timer)
      timer = window.setTimeout(load, 1000)
    })
    window.addEventListener('focus', load)
    return () => {
      clearTimeout(timer)
      stop()
      window.removeEventListener('focus', load)
    }
  }, [load])
}

const STATUS = { added: 'New', untracked: 'New', deleted: 'Deleted', renamed: 'Renamed', modified: '' }
const OMITTED = { binary: 'Binary file', large: 'Too large to show here', folder: 'A folder git does not look into' }

function rowsOf(file: ChangedFile): number {
  return file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0)
}

function Counts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <>
      {additions > 0 && <span className="text-add">+{additions}</span>}
      {deletions > 0 && <span className="text-remove">−{deletions}</span>}
    </>
  )
}

function FileDiff({ session, file, startsOpen }: { session: string; file: ChangedFile; startsOpen: boolean }) {
  const [choice, setChoice] = useKept<boolean | null>(`${session}:change:${file.path}`, null)
  const open = choice ?? startsOpen
  const slash = file.path.lastIndexOf('/', file.path.length - 2)
  return (
    <div className="mb-2 overflow-hidden rounded-[10px] border border-line">
      <button
        aria-expanded={open}
        title={file.path}
        onClick={() => setChoice(!open)}
        className="flex h-8 w-full items-center gap-2 px-2.5 text-left text-[13px] whitespace-nowrap text-soft hover:text-fg"
      >
        {open ? <ChevronDown /> : <ChevronRight />}
        <span className="flex min-w-0">
          <span className="truncate text-faint">{file.path.slice(0, slash + 1)}</span>
          <span className="shrink-0">{file.path.slice(slash + 1)}</span>
        </span>
        <span className="ml-auto flex shrink-0 gap-1.5 pl-2">
          <span className="text-faint">{STATUS[file.status]}</span>
          <Counts {...file} />
        </span>
      </button>
      {open && (
        <div className="border-t border-line">
          {file.oldPath && <p className="px-3 py-1 text-[12.5px] break-all text-faint">Renamed from {file.oldPath}</p>}
          {file.hunks.length === 0 ? (
            <p className="px-3 py-1.5 text-[12.5px] text-faint">{file.omitted ? OMITTED[file.omitted] : 'No content changes'}</p>
          ) : (
            <div className="code overflow-x-auto py-1 leading-[18px]">
              <div className="w-max min-w-full">
                {file.hunks.map((hunk, at) => (
                  <div key={at}>
                    {(at > 0 || hunk.context) && <div className="truncate px-3 text-faint select-none">⋯ {hunk.context}</div>}
                    <DiffRows lines={hunk.lines} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const note = 'px-2 py-6 text-center text-[13px] text-faint'

function Body({ session, changes }: { session: string; changes: Changes | null }) {
  if (!changes) return <p className={note}>Reading changes…</p>
  if (!changes.ok) {
    if (changes.reason === 'error') {
      return (
        <div role="alert" className={note}>
          <p>git could not read this folder.</p>
          <pre className="code mt-2 text-left whitespace-pre-wrap text-remove [overflow-wrap:anywhere]">{changes.message}</pre>
        </div>
      )
    }
    return (
      <p className={note}>
        {changes.reason === 'no-git'
          ? 'Showing changes needs git, which was not found.'
          : 'This folder is not a git repository, so there is nothing to compare with.'}
      </p>
    )
  }
  if (changes.files.length === 0) return <p className={note}>No changes since the last commit.</p>
  let shown = 0
  return (
    <>
      {changes.files.map((file) => {
        const rows = rowsOf(file)
        const startsOpen = rows <= OPEN_FILE && shown + rows <= OPEN_TOTAL
        if (startsOpen) shown += rows
        return <FileDiff key={file.path} session={session} file={file} startsOpen={startsOpen} />
      })}
      {changes.truncated && <p className={note}>Only the first {changes.files.length} files are listed.</p>}
    </>
  )
}

const iconButton = 'flex size-7 items-center justify-center rounded-md hover:bg-hover hover:text-fg'

export function ChangesPanel({ session, revision, onClose }: { session: string; revision: string; onClose: () => void }) {
  const [changes, load] = useChanges(session)
  useRefresh(load, revision)
  const [width, handle] = useDragSize('changes-width', Math.min(560, Math.max(300, Math.round(innerWidth * 0.4))), 260, 'x')
  const files = changes?.ok ? changes.files : []
  const total = (key: 'additions' | 'deletions') => files.reduce((sum, file) => sum + file[key], 0)

  return (
    <section aria-label="Changes" className="relative flex max-w-[60%] min-w-[220px] flex-col border-l border-[#262625]" style={{ width }}>
      <div aria-hidden="true" className="absolute inset-y-0 -left-[3px] z-10 w-[6px] cursor-ew-resize" {...handle} />
      <div className="flex h-9 shrink-0 items-center gap-2 pr-2 pl-4 text-[13px] text-faint">
        <span className="text-soft">Changes</span>
        <Counts additions={total('additions')} deletions={total('deletions')} />
        <button aria-label="Refresh changes" title="Refresh" onClick={load} className={`ml-auto ${iconButton}`}>
          <RefreshIcon />
        </button>
        <button aria-label="Close changes" title="Close (Ctrl+Shift+D)" onClick={onClose} className={iconButton}>
          <CloseIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        <Body session={session} changes={changes} />
      </div>
    </section>
  )
}

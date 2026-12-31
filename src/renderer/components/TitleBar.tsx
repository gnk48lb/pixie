import type { ReactNode } from 'react'
import { folderName } from '../../shared/format.ts'
import { firstMessage } from '../../shared/sidebar.ts'
import type { View } from '../../shared/view.ts'
import { newSession, openFolder } from '../store.ts'
import { ChangesIcon, FolderIcon, Mark, NewSessionIcon, SidebarIcon, TerminalIcon } from './icons.tsx'

/** The width of the session list, which the bar's left end lines up with. */
export const SIDEBAR_WIDTH = 268

interface ButtonProps {
  label: string
  title?: string
  pressed?: boolean
  /** Toggles of the side panels light up blue while their panel is open. */
  panel?: boolean
  onClick: () => void
  children: ReactNode
}

function IconButton({ label, title = label, pressed, panel, onClick, children }: ButtonProps) {
  const lit = panel ? 'bg-[#032042] text-link' : 'bg-[#262625] hover:bg-hover hover:text-fg'
  return (
    <button
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
      className={`relative flex size-[30px] shrink-0 items-center justify-center rounded-lg ${pressed ? lit : 'hover:bg-hover hover:text-fg'}`}
    >
      {children}
    </button>
  )
}

interface Props {
  view: View
  /** What the saved list calls the session on screen, shown until its history has arrived. */
  savedTitle: string | undefined
  sidebar: boolean
  onToggleSidebar: () => void
  /** A session that is neither on screen nor in a visible list has a question open. */
  waiting: boolean
  terminal: boolean
  onToggleTerminal: () => void
  changes: boolean
  onToggleChanges: () => void
  /** The settings page is up, which the buttons for the session do not apply to. */
  settings: boolean
}

export function TitleBar(props: Props) {
  const { view, savedTitle, sidebar, onToggleSidebar, waiting, terminal, onToggleTerminal, changes, onToggleChanges, settings } = props
  return (
    <header
      className="titlebar flex h-[36px] shrink-0 items-center pl-[15px] text-[#b4b2ad]"
      style={{
        // Keeps clear of the window buttons the system draws over this bar.
        paddingRight: 'calc(100vw - env(titlebar-area-width, 100vw) + 6px)',
        background: sidebar ? `linear-gradient(90deg, #111110 ${SIDEBAR_WIDTH}px, transparent ${SIDEBAR_WIDTH}px)` : undefined,
      }}
    >
      <div className="flex shrink-0 items-center gap-[5px]" style={{ width: sidebar ? SIDEBAR_WIDTH - 15 : undefined }}>
        <IconButton
          label={waiting ? 'Toggle sidebar: another session is waiting for your answer' : 'Toggle sidebar'}
          pressed={sidebar}
          onClick={onToggleSidebar}
        >
          <SidebarIcon />
          {waiting && <span className="absolute top-1 right-1 size-2 rounded-full bg-warn" />}
        </IconButton>
        <span className="pl-1">
          <Mark />
        </span>
      </div>
      {!settings && view.projectDir && (
        <span className="min-w-0 truncate pl-[18px] text-fg" title={view.projectDir}>
          {view.info?.sessionName ?? firstMessage(view) ?? savedTitle ?? folderName(view.projectDir)}
        </span>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-[3px] pl-3">
        {!sidebar && view.projectDir && (
          <IconButton label="New session" onClick={() => newSession()}>
            <NewSessionIcon />
          </IconButton>
        )}
        <IconButton label="Open folder" onClick={() => void openFolder()}>
          <FolderIcon />
        </IconButton>
        {!settings && view.projectDir && (
          <>
            <IconButton label="Terminal" title="Terminal (Ctrl+`)" pressed={terminal} panel onClick={onToggleTerminal}>
              <TerminalIcon />
            </IconButton>
            <IconButton label="Changes" title="Changes (Ctrl+Shift+D)" pressed={changes} panel onClick={onToggleChanges}>
              <ChangesIcon />
            </IconButton>
          </>
        )}
      </div>
    </header>
  )
}

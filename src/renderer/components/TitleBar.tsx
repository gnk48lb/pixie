import type { ReactNode } from 'react'
import type { View } from '../../shared/view.ts'
import { reportError } from '../store.ts'
import { FolderIcon, Mark, NewSessionIcon } from './icons.tsx'

export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="flex size-8 items-center justify-center rounded-lg hover:bg-hover hover:text-fg">
      {children}
    </button>
  )
}

export function TitleBar({ view, onOpenFolder }: { view: View; onOpenFolder: () => void }) {
  return (
    <header
      className="titlebar flex h-[42px] shrink-0 items-center gap-3 pl-[15px] text-[#b4b2ad]"
      // Keeps clear of the window buttons the system draws over this bar.
      style={{ paddingRight: 'calc(100vw - env(titlebar-area-width, 100vw) + 6px)' }}
    >
      <Mark />
      {view.projectDir && (
        <span className="min-w-0 truncate pl-2 text-fg" title={view.projectDir}>
          {view.info?.sessionName ?? folderName(view.projectDir)}
        </span>
      )}
      <div className="ml-auto flex items-center gap-[3px]">
        {view.projectDir && (
          <IconButton label="New session" onClick={() => void window.pixie.newSession().catch(reportError)}>
            <NewSessionIcon />
          </IconButton>
        )}
        <IconButton label="Open folder" onClick={onOpenFolder}>
          <FolderIcon />
        </IconButton>
      </div>
    </header>
  )
}

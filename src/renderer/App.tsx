import { useCallback, useEffect, useState } from 'react'
import type { StartupInfo } from '../shared/protocol.ts'
import { fileOf } from '../shared/sidebar.ts'
import type { View } from '../shared/view.ts'
import { Conversation } from './components/Conversation.tsx'
import { Footer } from './components/Footer.tsx'
import { SettingsPage } from './components/SettingsPage.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { SidePanels } from './components/SidePanels.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { TitleBar } from './components/TitleBar.tsx'
import { Toasts } from './components/Toasts.tsx'
import { useFileDrop, useImages } from './images.ts'
import {
  activeView,
  closeSettings,
  focusComposer,
  openFolder,
  openSettings,
  refreshSaved,
  reportError,
  SessionContext,
  showCached,
  showPrefs,
  showSession,
  useWorkspace,
} from './store.ts'

function Session({ id, view }: { id: string; view: View }) {
  const images = useImages(id)
  useFileDrop(images.add)
  return (
    <SessionContext.Provider value={id}>
      <Conversation view={view} />
      <Footer view={view} images={images} />
    </SessionContext.Provider>
  )
}

const NARROW = '(max-width: 759px)'
const PREFERENCE = 'sidebar'

/** Shown unless the window is narrow; a person's own choice wins and is remembered. */
function useSidebar(): [boolean, () => void] {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches)
  const [choice, setChoice] = useState<boolean | null>(() => {
    try {
      const saved = localStorage.getItem(PREFERENCE)
      return saved === null ? null : saved === 'open'
    } catch {
      return null
    }
  })
  useEffect(() => {
    const query = matchMedia(NARROW)
    const change = () => setNarrow(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  const open = choice ?? !narrow
  const toggle = () => {
    setChoice(!open)
    try {
      localStorage.setItem(PREFERENCE, open ? 'closed' : 'open')
    } catch {
      // Then the choice lasts until the window closes.
    }
  }
  return [open, toggle]
}

/**
 * Ctrl+` for the terminal, Ctrl+Shift+D for the changes, Ctrl+, for the settings. Captured first, so
 * they work while typing.
 */
function useShortcuts(toggleTerminal: () => void, toggleChanges: () => void, settings: boolean) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return
      if (!event.shiftKey && (event.key === ',' || event.code === 'Comma')) {
        openSettings()
        // The built-in terminal must not get the comma too.
        event.stopPropagation()
      }
      // The panels are out of sight behind the settings page.
      else if (settings) return
      else if (event.code === 'Backquote') toggleTerminal()
      else if (event.shiftKey && event.code === 'KeyD') toggleChanges()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [toggleTerminal, toggleChanges, settings])
}

/** Changes when a tool call settles or a run ends: the moments files are likely to have changed. */
function revisionOf(view: View): string {
  const settled = Object.values(view.tools).filter((tool) => tool.status !== 'pending' && tool.status !== 'running')
  return `${settled.length}:${view.running}`
}

/** Closing a panel from the keyboard must not leave the focus nowhere. */
function keepFocus(): void {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) focusComposer()
  })
}

export function App() {
  const workspace = useWorkspace()
  const view = activeView(workspace)
  const [startup, setStartup] = useState<StartupInfo | null>(null)
  const [sidebar, toggleSidebar] = useSidebar()
  const [terminal, setTerminal] = useState(false)
  const [changes, setChanges] = useState(false)
  const toggleTerminal = useCallback(() => {
    setTerminal((open) => !open)
    keepFocus()
  }, [])
  const toggleChanges = useCallback(() => {
    setChanges((open) => !open)
    keepFocus()
  }, [])
  useShortcuts(toggleTerminal, toggleChanges, workspace.settings)
  const leaveSettings = useCallback(() => {
    closeSettings()
    keepFocus()
  }, [])
  const waiting = !sidebar && [...workspace.views].some(([id, each]) => id !== workspace.active && each.dialogs.length > 0)

  useEffect(() => {
    window.pincers.startup().then((info) => {
      setStartup(info)
      showPrefs(info.settings)
      showCached(info.saved)
      refreshSaved()
      if (info.show) showSession(info.show)
    }, reportError)
  }, [])

  return (
    <div className="flex h-full flex-col">
      <TitleBar
        view={view}
        savedTitle={workspace.saved.find((each) => each.file === fileOf(view))?.title}
        sidebar={sidebar}
        onToggleSidebar={toggleSidebar}
        waiting={waiting}
        terminal={terminal}
        onToggleTerminal={toggleTerminal}
        changes={changes}
        onToggleChanges={toggleChanges}
        settings={workspace.settings}
      />
      <div className="flex min-h-0 flex-1">
        {sidebar && <Sidebar workspace={workspace} piVersion={startup?.piVersion} />}
        <div className="relative flex min-w-0 flex-1">
          {/* Stays as it is under the settings page, the terminal included, but out of reach. */}
          <div className="flex min-w-0 flex-1" inert={workspace.settings}>
            <div className="flex min-w-[300px] flex-1 flex-col">
              {workspace.active && view.projectDir ? (
                <Session key={workspace.active} id={workspace.active} view={view} />
              ) : (
                <StartScreen startup={startup} opening={workspace.opening} onOpen={(dir) => void openFolder(dir)} />
              )}
            </div>
            {(terminal || changes) && workspace.active && view.projectDir && (
              <SidePanels
                session={workspace.active}
                dir={view.projectDir}
                revision={revisionOf(view)}
                terminal={terminal}
                onCloseTerminal={toggleTerminal}
                changes={changes}
                onCloseChanges={toggleChanges}
              />
            )}
          </div>
          {workspace.settings && <SettingsPage onClose={leaveSettings} />}
        </div>
      </div>
      <Toasts session={workspace.active} toasts={view.toasts} shell={workspace.shell.toasts} />
    </div>
  )
}

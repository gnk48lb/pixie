import { useCallback, useEffect, useState } from 'react'
import type { StartupInfo } from '../shared/protocol.ts'
import type { View } from '../shared/view.ts'
import { Conversation } from './components/Conversation.tsx'
import { Footer } from './components/Footer.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { TerminalPanel } from './components/TerminalPanel.tsx'
import { TitleBar } from './components/TitleBar.tsx'
import { Toasts } from './components/Toasts.tsx'
import { useFileDrop, useImages } from './images.ts'
import { activeView, focusComposer, openFolder, refreshSaved, reportError, SessionContext, useWorkspace } from './store.ts'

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

/** Ctrl+` for the terminal. Captured first, so that they also work while typing in it. */
function useShortcuts(toggleTerminal: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return
      if (event.code !== 'Backquote') return
      event.preventDefault()
      toggleTerminal()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [toggleTerminal])
}

export function App() {
  const workspace = useWorkspace()
  const view = activeView(workspace)
  const [startup, setStartup] = useState<StartupInfo | null>(null)
  const [sidebar, toggleSidebar] = useSidebar()
  const [terminal, setTerminal] = useState(false)
  const toggleTerminal = useCallback(() => {
    setTerminal((open) => !open)
    // Closing it from the keyboard must not leave the focus nowhere.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) focusComposer()
    })
  }, [])
  useShortcuts(toggleTerminal)
  const waiting = !sidebar && [...workspace.views].some(([id, each]) => id !== workspace.active && each.dialogs.length > 0)

  useEffect(() => {
    window.pixie.startup().then((info) => {
      setStartup(info)
      refreshSaved()
    }, reportError)
  }, [])

  return (
    <div className="flex h-full flex-col">
      <TitleBar
        view={view}
        sidebar={sidebar}
        onToggleSidebar={toggleSidebar}
        waiting={waiting}
        terminal={terminal}
        onToggleTerminal={toggleTerminal}
        changes={false}
        onToggleChanges={() => {}}
      />
      <div className="flex min-h-0 flex-1">
        {sidebar && <Sidebar workspace={workspace} piVersion={startup?.piVersion} />}
        <div className="flex min-w-0 flex-1 flex-col">
          {workspace.active && view.projectDir ? (
            <Session key={workspace.active} id={workspace.active} view={view} />
          ) : (
            <StartScreen startup={startup} opening={workspace.opening} onOpen={(dir) => void openFolder(dir)} />
          )}
          {terminal && workspace.active && view.projectDir && (
            <TerminalPanel key={view.projectDir} session={workspace.active} dir={view.projectDir} onClose={toggleTerminal} />
          )}
        </div>
      </div>
      <Toasts session={workspace.active} toasts={view.toasts} shell={workspace.shell.toasts} />
    </div>
  )
}

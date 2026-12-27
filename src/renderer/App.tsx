import { useCallback, useEffect, useState } from 'react'
import type { StartupInfo } from '../shared/protocol.ts'
import type { View } from '../shared/view.ts'
import { Conversation } from './components/Conversation.tsx'
import { Footer } from './components/Footer.tsx'
import { StartScreen } from './components/StartScreen.tsx'
import { TitleBar } from './components/TitleBar.tsx'
import { Toasts } from './components/Toasts.tsx'
import { useFileDrop, useImages } from './images.ts'
import { reportError, useView } from './store.ts'

function Session({ view }: { view: View }) {
  const images = useImages()
  useFileDrop(images.add)
  return (
    <>
      <Conversation view={view} />
      <Footer view={view} images={images} />
    </>
  )
}

export function App() {
  const view = useView()
  const [startup, setStartup] = useState<StartupInfo | null>(null)
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    window.pixie.startup().then(setStartup, reportError)
  }, [])

  const openFolder = useCallback(async (dir?: string) => {
    try {
      const target = dir ?? (await window.pixie.pickFolder())
      if (!target) return
      setOpening(true)
      const result = await window.pixie.openProject(target)
      if (!result.ok && result.error) reportError(result.error)
    } catch (error) {
      reportError(error)
    } finally {
      setOpening(false)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <TitleBar view={view} onOpenFolder={() => void openFolder()} />
      {view.projectDir ? (
        <Session key={view.projectDir} view={view} />
      ) : (
        <StartScreen startup={startup} opening={opening} onOpen={(dir) => void openFolder(dir)} />
      )}
      <Toasts toasts={view.toasts} />
    </div>
  )
}

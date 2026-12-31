/** Pincers' own settings. It lies over the conversation; the session list stays in reach. */
import { useEffect, useRef, useState } from 'react'
import type { Settings } from '../../shared/protocol.ts'
import { reportError } from '../store.ts'
import { CloseIcon } from './icons.tsx'

const button = 'h-8 shrink-0 rounded-[9px] bg-[#373736] px-3.5 text-[14px] hover:bg-[#424240]'

export function SettingsPage({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Typing must not go anywhere out of sight.
    page.current!.focus()
    window.pincers.settings().then(setSettings, reportError)
  }, [])
  useEffect(() => {
    // Heard from wherever the focus is: a notice that is dismissed, say, leaves it nowhere.
    const onKey = (event: KeyboardEvent) => {
      // A menu, a question and the search box have their own use for Escape.
      if (event.key === 'Escape' && !(event.target as Element).closest('dialog, [role="menu"], input')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const change = (request: Promise<Settings>) => void request.then(setSettings, reportError)

  return (
    <div
      ref={page}
      role="region"
      aria-label="Settings"
      tabIndex={-1}
      className="absolute inset-0 overflow-y-auto bg-bg outline-none"
    >
      <div className="mx-auto max-w-[720px] px-6 py-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[20px] font-semibold text-bright">Settings</h1>
          <button
            aria-label="Close settings"
            title="Close (Esc)"
            onClick={onClose}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-hover hover:text-fg"
          >
            <CloseIcon />
          </button>
        </div>
        {settings && (
          <section aria-label="Export" className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line p-4">
            <div className="min-w-0 flex-[1_1_260px]">
              <h2 className="text-bright">Export folder</h2>
              <p className="text-[13px] text-faint">Where “Export” in the session list saves its files.</p>
              <p className="mt-1.5 font-mono text-[13px] text-soft [overflow-wrap:anywhere]">{settings.exportDir}</p>
            </div>
            <div className="flex gap-2">
              {!settings.exportDirIsDefault && (
                <button onClick={() => change(window.pincers.resetExportDir())} className={button}>
                  Use default
                </button>
              )}
              <button onClick={() => change(window.pincers.chooseExportDir())} className={button}>
                Change…
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

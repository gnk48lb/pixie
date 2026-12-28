import { useEffect, useRef } from 'react'
import { folderName } from '../../shared/format.ts'
import { reportError } from '../store.ts'
import { attach, type Screen } from '../terminal.ts'
import { useDragSize } from '../useDragSize.ts'
import { CloseIcon } from './icons.tsx'

export function TerminalPanel({ session, dir, onClose }: { session: string; dir: string; onClose: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  // Only opening the panel moves the focus into it; switching sessions leaves it where it is.
  const takeFocus = useRef(true)
  const [height, handle] = useDragSize('terminal-height', 260, 120, 'y')

  useEffect(() => {
    const node = container.current!
    const abort = new AbortController()
    let screen: Screen | null = null
    const observer = new ResizeObserver(() => screen?.fit.fit())
    attach(session, node, abort.signal).then((attached) => {
      screen = attached
      if (!screen) return
      observer.observe(node)
      if (takeFocus.current) screen.xterm.focus()
      takeFocus.current = false
    }, reportError)
    return () => {
      abort.abort()
      observer.disconnect()
    }
  }, [session])

  return (
    <section aria-label="Terminal" className="relative flex max-h-[70%] shrink-0 flex-col border-t border-[#262625]" style={{ height }}>
      <div aria-hidden="true" className="absolute inset-x-0 -top-[3px] z-10 h-[6px] cursor-ns-resize" {...handle} />
      <div className="flex h-8 shrink-0 items-center gap-2 pr-2 pl-4 text-[13px] text-faint">
        <span className="text-soft">Terminal</span>
        <span className="min-w-0 truncate" title={dir}>
          {folderName(dir)}
        </span>
        <button aria-label="Close terminal" title="Close (Ctrl+`)" onClick={onClose} className="ml-auto flex size-7 items-center justify-center rounded-md hover:bg-hover hover:text-fg">
          <CloseIcon />
        </button>
      </div>
      <div ref={container} className="min-h-0 flex-1 overflow-hidden pl-4" />
    </section>
  )
}

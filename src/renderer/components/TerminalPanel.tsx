import { type PointerEventHandler, useEffect, useRef } from 'react'
import { reportError } from '../store.ts'
import { attach, type Screen } from '../terminal.ts'
import { PanelCard } from './PanelCard.tsx'

interface Props {
  session: string
  onClose: () => void
  /** Set when another panel is above: then the terminal has a height of its own, dragged by its top edge. */
  stacked?: {
    height: number
    handle: Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp', PointerEventHandler<HTMLElement>>
  }
}

export function TerminalPanel({ session, onClose, stacked }: Props) {
  const container = useRef<HTMLDivElement>(null)
  // Only opening the panel moves the focus into it; switching sessions leaves it where it is.
  const takeFocus = useRef(true)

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
    <PanelCard
      name="Terminal"
      closeTitle="Close (Ctrl+`)"
      onClose={onClose}
      className={stacked ? 'max-h-[75%] shrink-0' : 'flex-1'}
      style={stacked && { height: stacked.height }}
    >
      {stacked && <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-[5px] cursor-ns-resize" {...stacked.handle} />}
      <div ref={container} className="mb-1.5 min-h-0 flex-1 overflow-hidden pl-[9px]" />
    </PanelCard>
  )
}

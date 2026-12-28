import { type PointerEvent, useRef, useState } from 'react'

/**
 * The width or height of a panel that sits at the right or bottom edge and is dragged by its other
 * edge. It is remembered.
 */
export function useDragSize(key: string, initial: number, min: number, axis: 'x' | 'y') {
  const [size, setSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key))
      return saved >= min ? saved : initial
    } catch {
      return initial
    }
  })
  const drag = useRef<{ from: number; size: number; latest: number } | null>(null)
  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const panel = event.currentTarget.parentElement!.getBoundingClientRect()
      const from = axis === 'x' ? event.clientX : event.clientY
      const now = axis === 'x' ? panel.width : panel.height
      drag.current = { from, size: now, latest: now }
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!drag.current) return
      const at = axis === 'x' ? event.clientX : event.clientY
      // The panel grows as its edge is pulled towards the top or the left.
      drag.current.latest = Math.max(min, Math.round(drag.current.size + drag.current.from - at))
      setSize(drag.current.latest)
    },
    onPointerUp() {
      if (!drag.current) return
      try {
        localStorage.setItem(key, String(drag.current.latest))
      } catch {
        // Then the size lasts until the window closes.
      }
      drag.current = null
    },
  }
  return [size, handle] as const
}

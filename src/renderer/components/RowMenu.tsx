/** What can be done with a session in the list: a small menu at the pointer or under its button. */
import { useEffect, useRef } from 'react'
import { ExportIcon, TrashIcon } from './icons.tsx'

interface Props {
  x: number
  y: number
  /** Why deleting is not possible now. */
  busy: boolean
  onExport: () => void
  onDelete: () => void
  onClose: () => void
}

const item = 'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left'

export function RowMenu({ x, y, busy, onExport, onDelete, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menu.current!.focus()
    const away = (event: Event) => {
      if (!menu.current!.contains(event.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('wheel', away, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('wheel', away, true)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  return (
    <div
      ref={menu}
      role="menu"
      tabIndex={-1}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      className="fixed z-40 w-44 rounded-[10px] border border-line-strong bg-menu p-1 text-[14px] shadow-lg shadow-black/40 outline-none"
      // Kept inside the window.
      style={{ left: Math.min(x, innerWidth - 184), top: Math.min(y, innerHeight - 84) }}
    >
      <button role="menuitem" onClick={onExport} className={`${item} hover:bg-hover`}>
        <ExportIcon />
        Export
      </button>
      <button
        role="menuitem"
        disabled={busy}
        title={busy ? 'Stop the session first' : undefined}
        onClick={onDelete}
        className={`${item} text-remove enabled:hover:bg-hover disabled:opacity-45`}
      >
        <TrashIcon />
        Delete
      </button>
    </div>
  )
}

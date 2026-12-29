/** The frame the side panels share: a bordered card with its name and buttons on top. */
import type { CSSProperties, ReactNode } from 'react'
import { CloseIcon } from './icons.tsx'

export const panelButton = 'flex size-[26px] items-center justify-center rounded-md hover:bg-hover hover:text-fg'

interface Props {
  name: string
  /** What follows the name. */
  detail?: ReactNode
  /** Buttons before the one that closes the panel. */
  actions?: ReactNode
  closeTitle: string
  onClose: () => void
  className?: string
  style?: CSSProperties
  children: ReactNode
}

export function PanelCard({ name, detail, actions, closeTitle, onClose, className = 'flex-1', style, children }: Props) {
  return (
    <section aria-label={name} className={`relative flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-line bg-sunken ${className}`} style={style}>
      <div className="flex h-[34px] shrink-0 items-center gap-2 pr-1.5 pl-3 text-[13px] text-muted">
        <span>{name}</span>
        {detail}
        <span className="ml-auto flex items-center">
          {actions}
          <button aria-label={`Close ${name.toLowerCase()}`} title={closeTitle} onClick={onClose} className={panelButton}>
            <CloseIcon />
          </button>
        </span>
      </div>
      {children}
    </section>
  )
}

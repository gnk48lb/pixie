import type { ReactNode } from 'react'

/** A label above what it describes, shown on hover or keyboard focus. `align` is the edge the two share. */
export function Tooltip({ label, align, children }: { label: ReactNode; align: 'start' | 'end'; children: ReactNode }) {
  // One line of text sits in a pill, more than that in a card.
  const shape = typeof label === 'string' ? 'rounded-full px-3 py-1' : 'rounded-[10px] px-3 py-1.5'
  return (
    <span className="group/tip relative flex">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute bottom-full z-20 mb-1 w-max border border-line-strong bg-menu text-[13px] leading-5 text-bright opacity-0 transition-[opacity,visibility] group-hover/tip:visible group-hover/tip:opacity-100 group-hover/tip:delay-300 group-has-[:focus-visible]/tip:visible group-has-[:focus-visible]/tip:opacity-100 ${shape} ${align === 'end' ? 'right-0' : 'left-0'}`}
      >
        {label}
      </span>
    </span>
  )
}

/** What moves while pi is at work: two roses beside a group, three dots at the end of the conversation. */
import { formatCount, formatElapsed } from '../../shared/format.ts'
import { streamingTokens, type View } from '../../shared/view.ts'
import { useNow } from '../useNow.ts'

interface Shades {
  petal: string
  heart: string
  edge: string
}

const PERIWINKLE: Shades = { petal: '#8f9cd6', heart: '#b3bdee', edge: '#6a77b0' }
const SKY: Shades = { petal: '#9ec5e3', heart: '#c8e3f5', edge: '#6a98b8' }

const OUTER = [
  [10, 5.5],
  [14.28, 8.61],
  [12.65, 13.64],
  [7.35, 13.64],
  [5.72, 8.61],
]

const HEART = [
  'M4.6 9.2C5 5.9 7.6 4.3 10.4 4.5c2.9.2 5 2.2 5.1 5.1c-1.5-1.9-3.3-2.7-5.3-2.6c-2.3.1-4.1.9-5.6 2.2z',
  'M15.3 9.4c.6 3-.9 5.3-3.4 6.2c-2.6.9-5.4 0-6.7-2.5c2.1 1.1 4 1.3 5.9.7c2.1-.7 3.5-2.3 4.2-4.4z',
  'M6.3 11.6C5.8 9.2 7.2 7.4 9.4 6.9c2.4-.4 4.2.8 4.7 2.9c-1.1-1.2-2.5-1.6-3.9-1.2c-1.8.5-2.9 1.6-3.9 3z',
  'M13.1 10.6c.2 2-1.1 3.4-3 3.5c-1.7 0-3-1.1-3.1-2.7c1 1 2.2 1.3 3.4.9c1.3-.4 2.1-1 2.7-1.7z',
  'M8.5 10.3c0-1.2 1-2 2.1-1.8c1 .2 1.7 1.1 1.5 2.1c-.6-.7-1.3-.9-2-.7c-.7.1-1.2.3-1.6.4z',
]

/** One rose seen from above, in three shades of one colour so that it still reads at the size of a letter. */
function Rose({ petal, heart, edge, className }: Shades & { className: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`size-full ${className}`}>
      {OUTER.map(([cx, cy]) => (
        <circle key={`${cx}:${cy}`} cx={cx} cy={cy} r="4.8" fill={petal} stroke={edge} strokeWidth="0.7" />
      ))}
      <circle cx="10" cy="10" r="6.1" fill={petal} />
      <g fill={heart} stroke={edge} strokeWidth="0.8" strokeLinejoin="round">
        {HEART.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  )
}

export function Roses() {
  return (
    <span aria-hidden="true" className="relative h-5 w-6 shrink-0" data-testid="roses">
      <span className="bloom absolute top-0 left-0 size-[17px]">
        <Rose {...PERIWINKLE} className="turn" />
      </span>
      <span className="bloom bloom-later absolute right-0 bottom-0 size-3">
        <Rose {...SKY} className="turn turn-back" />
      </span>
    </span>
  )
}

function Dots() {
  return (
    <span aria-hidden="true" className="flex h-7 w-11 shrink-0 items-center justify-center gap-1 rounded-full bg-[#1f1f20]">
      {[0, 1, 2].map((at) => (
        <span key={at} className="typing size-[7px] rounded-full bg-[#6f7175]" style={{ animationDelay: `${at * 0.2}s` }} />
      ))}
    </span>
  )
}

/** `since`: when the run began, if no group above is showing its timer. */
export function Indicator({ view, since }: { view: View; since: number | null }) {
  const now = useNow(since !== null)
  // While a question is open pi is waiting for the person, not working.
  if (view.dialogs.length > 0 || (!view.running && !view.compacting && !view.retry)) return null
  const tokens = streamingTokens(view)
  const doing = view.retry
    ? `Retrying (${view.retry.attempt} of ${view.retry.maxAttempts}): ${view.retry.error}`
    : view.compacting
      ? 'Compacting context…'
      : tokens > 0
        ? `${formatCount(tokens)} ${tokens === 1 ? 'token' : 'tokens'}`
        : ''
  return (
    <div className="mt-2.5 flex items-center gap-3 pl-1 text-faint" role="status">
      <Dots />
      <span className="min-w-0 truncate" title={view.retry?.error}>
        {[since === null ? '' : formatElapsed(now - since), doing].filter(Boolean).join(' · ')}
      </span>
    </div>
  )
}

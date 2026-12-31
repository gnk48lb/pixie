/** What moves while pi is at work: two roses beside a group, three dots at the end of the conversation. */
import { formatCount, formatElapsed } from '../../shared/format.ts'
import { streamingTokens, type View } from '../../shared/view.ts'
import { useNow } from '../useNow.ts'

interface Shades {
  petal: string
  heart: string
  edge: string
}

const PERIWINKLE: Shades = { petal: '#8f9cd6', heart: '#b3bdee', edge: '#59669f' }
const SKY: Shades = { petal: '#9ec5e3', heart: '#cbe5f6', edge: '#53809f' }

type Point = [number, number]
const written = ([x, y]: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`
const between = ([ax, ay]: Point, [bx, by]: Point): Point => [(ax + bx) / 2, (ay + by) / 2]

/**
 * One petal of a rose seen from above: a rim that is a little squared off and uneven, set off the middle.
 * Each is turned by the golden angle from the one before, so that no two line up and the flower has no
 * corners or five-fold shape.
 */
function petalPath([off, radius]: Point, at: number): string {
  const turn = ((at * 137.5 + 20) * Math.PI) / 180
  const points = Array.from({ length: 24 }, (_, step): Point => {
    const angle = (2 * Math.PI * step) / 24
    const uneven = 0.02 * Math.cos(3 * (angle - turn)) + 0.012 * Math.cos(2 * (angle - turn) + 1.3)
    const rim = radius * (1 + uneven) * (1 + 0.035 * Math.cos(4 * (angle - turn)))
    return [12 + off * Math.cos(turn) + rim * Math.cos(angle), 12 + off * Math.sin(turn) + rim * Math.sin(angle)]
  })
  const curves = points.map((point, i) => `Q${written(point)} ${written(between(point, points[(i + 1) % 24]!))}`)
  return `M${written(between(points[23]!, points[0]!))}${curves.join('')}Z`
}

/** Outermost first: how far off the middle each petal sits, and its size, in a box of 24. */
const PETALS = ([[2.1, 9], [2.1, 8.8], [2, 8.4], [1.9, 6.8], [1.7, 5.8], [1.4, 4.7], [1.1, 3.7], [0.9, 2.7], [0.6, 1.6]] as Point[]).map(
  petalPath,
)

/** Shades of one colour, lighter and darker by turns towards the dark middle, to read at the size of a letter. */
function Rose({ petal, heart, edge, className }: Shades & { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`size-full ${className}`} stroke={edge} strokeWidth="0.85">
      {PETALS.map((d, at) => (
        <path key={d} d={d} fill={at === PETALS.length - 1 ? edge : at < 3 || at % 2 === 0 ? petal : heart} />
      ))}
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

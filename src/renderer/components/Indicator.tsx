/** The moving dots that say pi is at work, and what it is spending. */
import { formatCount } from '../../shared/format.ts'
import { streamingTokens, type View } from '../../shared/view.ts'

const delays = (step: number) => (index: number) => ({ animationDelay: `${index * step}s` })

export function SpinningDots() {
  const delay = delays(0.3)
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0 fill-accent">
      <circle className="dot" cx="6.5" cy="4.5" r="2.1" style={delay(0)} />
      <circle className="dot" cx="13" cy="6.5" r="2.1" style={delay(1)} />
      <circle className="dot" cx="11.5" cy="13" r="2.1" style={delay(2)} />
      <circle className="dot" cx="5" cy="11" r="2.1" style={delay(3)} />
    </svg>
  )
}

export function Indicator({ view }: { view: View }) {
  // While a question is open pi is waiting for the person, not working.
  if (view.dialogs.length > 0 || (!view.running && !view.compacting && !view.retry)) return null
  const tokens = streamingTokens(view)
  const delay = delays(0.2)
  return (
    <div className="mt-2.5 flex items-center gap-[18px] pl-2.5 text-faint" role="status">
      <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true" className="shrink-0 fill-accent">
        <circle className="dot" cx="2" cy="8" r="1.6" style={delay(0)} />
        <circle className="dot" cx="8" cy="8" r="2.3" style={delay(1)} />
        <circle className="dot" cx="17" cy="6.5" r="3.6" style={delay(2)} />
      </svg>
      <span className="min-w-0 truncate" title={view.retry?.error}>
        {view.retry
          ? `Retrying (${view.retry.attempt} of ${view.retry.maxAttempts}): ${view.retry.error}`
          : view.compacting
            ? 'Compacting context…'
            : tokens > 0
              ? `${formatCount(tokens)} ${tokens === 1 ? 'token' : 'tokens'}`
              : ''}
      </span>
    </div>
  )
}

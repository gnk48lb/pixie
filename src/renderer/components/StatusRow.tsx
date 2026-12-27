import { formatCount } from '../../shared/format.ts'
import type { View } from '../../shared/view.ts'

function ContextRing({ tokens, window: size, percent }: { tokens: number | null; window: number; percent: number | null }) {
  const label =
    percent === null
      ? `Context size ${formatCount(size)}`
      : `Context ${Math.round(percent)}% used (${formatCount(tokens ?? 0)} of ${formatCount(size)})`
  const circumference = 2 * Math.PI * 6
  return (
    <span title={label} role="img" aria-label={label} className="flex size-5 shrink-0 items-center justify-center">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="#3d3c39" strokeWidth="2.5" />
        {percent !== null && percent > 0 && (
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="#5b9cf0"
            strokeWidth="2.5"
            strokeDasharray={`${(Math.min(percent, 100) / 100) * circumference} ${circumference}`}
            transform="rotate(-90 8 8)"
          />
        )}
      </svg>
    </span>
  )
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function StatusRow({ view }: { view: View }) {
  const { info, statuses } = view
  const used = info?.tokens && info.tokens.input + info.tokens.output > 0 ? info.tokens : null
  const cost = info?.costUsd ? `$${info.costUsd.toFixed(info.costUsd < 1 ? 4 : 2)}` : null
  return (
    <div className="flex h-[53px] items-center gap-4 pr-[17px] pl-[19px] text-[14.5px] whitespace-nowrap text-soft">
      {Object.entries(statuses).map(([key, text]) => (
        <span key={key} title={text} className="max-w-60 shrink-0 truncate">
          {text}
        </span>
      ))}
      {used && (
        <span className="min-w-0 truncate text-[13.5px] text-faint">
          {[cost, `${formatCount(used.input)} in`, `${formatCount(used.output)} out`].filter(Boolean).join(' · ')}
        </span>
      )}
      <span className="ml-auto flex min-w-0 shrink-0 gap-[9px]">
        {info?.model && (
          <>
            <span className="max-w-80 truncate" title={`${info.model.provider}/${info.model.id}`}>
              {info.model.name} · {info.model.provider}
            </span>
            {info.thinkingLevel && <span className="text-faint">{capitalize(info.thinkingLevel)}</span>}
          </>
        )}
        {!info && !view.exit && <span className="text-faint">Starting pi…</span>}
      </span>
      {info?.context && <ContextRing {...info.context} />}
    </div>
  )
}

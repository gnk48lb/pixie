/** What is under a message: when it was said, and what can be done with it. */
import { memo } from 'react'
import { formatAgo, formatDateTime } from '../../shared/format.ts'
import { useCopy } from '../useCopy.ts'
import { useHalfMinute } from '../useNow.ts'
import { CheckIcon, CopyIcon, RewindIcon } from './icons.tsx'
import { Tooltip } from './Tooltip.tsx'

type Align = 'start' | 'end'

const button = 'flex size-7 items-center justify-center rounded-md hover:bg-hover hover:text-fg'

function Age({ at, align }: { at: number; align: Align }) {
  const now = useHalfMinute()
  return (
    <Tooltip label={formatDateTime(at, navigator.language)} align={align}>
      <time dateTime={new Date(at).toISOString()} className="flex h-7 items-center px-1.5">
        {formatAgo(now - at)}
      </time>
    </Tooltip>
  )
}

function Copy({ text, align }: { text: string; align: Align }) {
  const [copied, copy] = useCopy(text)
  return (
    <Tooltip label={copied ? 'Copied' : 'Copy'} align={align}>
      <button aria-label="Copy message" onClick={copy} className={button}>
        {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      </button>
    </Tooltip>
  )
}

/** A place holder: what it will do is not decided yet. */
function Rewind() {
  const label = (
    <>
      <div>Rewind to here</div>
      <div className="text-muted">Not available yet.</div>
    </>
  )
  return (
    <Tooltip label={label} align="end">
      <button aria-label="Rewind to here" aria-disabled="true" className={button}>
        <RewindIcon />
      </button>
    </Tooltip>
  )
}

interface Props {
  /** The person's own message, on the right; otherwise a reply. */
  own: boolean
  at: number | undefined
  /** What Copy takes. */
  text: string
}

/**
 * It takes its room all the time and only its opacity changes, so nothing moves when it shows. The
 * `group/turn` around it is what has to be hovered.
 */
export const MessageFooter = memo(function MessageFooter({ own, at, text }: Props) {
  const align = own ? 'end' : 'start'
  const age = at === undefined ? null : <Age at={at} align={align} />
  const copy = text ? <Copy text={text} align={align} /> : null
  return (
    <div
      data-footer
      className={`flex h-7 items-center gap-0.5 text-[13px] text-faint opacity-0 select-none group-hover/turn:opacity-100 has-[:focus-visible]:opacity-100 ${own ? '' : '-mt-1.5 mb-1.5 -ml-0.5'}`}
    >
      {own ? (
        <>
          {age}
          {copy}
          <Rewind />
        </>
      ) : (
        <>
          {copy}
          {age}
        </>
      )}
    </div>
  )
})

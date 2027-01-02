/** Everything below the conversation: extension widgets, the queue, the message box and the status row. */
import { useCallback, useEffect } from 'react'
import { parseChecklist } from '../../shared/checklist.ts'
import type { View } from '../../shared/view.ts'
import type { Images } from '../images.ts'
import { reportError, useKept, useSession } from '../store.ts'
import { useColumn } from '../useColumn.ts'
import { Composer } from './Composer.tsx'
import { StatusRow } from './StatusRow.tsx'

function Widgets({ view, placement }: { view: View; placement: 'above' | 'below' }) {
  // Checklists are drawn as task lists in the conversation instead.
  const widgets = Object.entries(view.widgets).filter(
    ([, widget]) => widget.placement === placement && !parseChecklist(widget.lines)?.length,
  )
  return widgets.map(([key, widget]) => (
    <pre key={key} className="code mb-2 max-h-40 overflow-auto rounded-[10px] border border-line px-3 py-2 whitespace-pre-wrap text-muted">
      {widget.lines.join('\n')}
    </pre>
  ))
}

function Queue({ view, onClear }: { view: View; onClear: () => void }) {
  const rows = [
    ...view.queue.steering.map((text) => ({ kind: 'steer', text })),
    ...view.queue.followUp.map((text) => ({ kind: 'follow-up', text })),
  ]
  if (rows.length === 0) return null
  return (
    <div className="mb-2 flex items-start gap-2.5 rounded-[10px] border border-dashed border-[#45443f] py-1 pr-2 pl-3.5 text-[14px]">
      <ul className="max-h-24 min-w-0 flex-1 overflow-y-auto">
        {rows.map((row, at) => (
          <li key={at} className="flex gap-2.5">
            <span className="shrink-0 text-faint">Queued · {row.kind}</span>
            <span className="truncate">{row.text}</span>
          </li>
        ))}
      </ul>
      <button onClick={onClear} title="Move back into the message box" className="shrink-0 rounded-[7px] px-2 text-[13px] text-muted hover:bg-hover hover:text-fg">
        Clear queue
      </button>
    </div>
  )
}

export function Footer({ view, images }: { view: View; images: Images }) {
  const session = useSession()
  const column = useColumn()
  const [text, setText] = useKept(`${session}:text`, '')

  // An extension can put text into the box, for example to hand over to a new session.
  const draft = view.draft
  const [applied, setApplied] = useKept(`${session}:draft`, 0)
  useEffect(() => {
    if (!draft || draft.seq <= applied) return
    setText(draft.text)
    setApplied(draft.seq)
  }, [draft, applied, setText, setApplied])

  /** Messages that never reached the agent come back to the box, ahead of what is being typed. */
  const restore = useCallback(
    (dropped: string[]) => {
      if (dropped.length > 0) setText((current) => [...dropped, current].filter(Boolean).join('\n\n'))
    },
    [setText],
  )
  const stop = () => void window.pincers.stop(session).then(restore, reportError)
  const clearQueue = () => void window.pincers.clearQueue(session).then(restore, reportError)

  return (
    <footer className="shrink-0 px-[14px]">
      <div className="mx-auto" style={column}>
        <Widgets view={view} placement="above" />
        <Queue view={view} onClear={clearQueue} />
        {view.info && !view.info.model && (
          <div className="mb-2 flex items-center gap-3 rounded-[10px] border border-[#54472a] bg-[#1d1b16] px-3.5 py-2 text-[14px]">
            <span className="min-w-0 flex-1">
              No model is set up yet. Run <code className="font-mono text-accent">pi auth login</code> in a terminal, then restart.
            </span>
            <button onClick={() => void window.pincers.restart(session).catch(reportError)} className="shrink-0 rounded-[7px] border border-[#45443f] px-2.5 py-0.5 hover:bg-hover">
              Restart
            </button>
          </div>
        )}
        <Composer
          text={text}
          setText={setText}
          images={images}
          running={view.running}
          disabled={view.exit !== null}
          imageInput={view.info?.model?.imageInput ?? true}
          onStop={stop}
        />
        <StatusRow view={view} />
        <Widgets view={view} placement="below" />
      </div>
    </footer>
  )
}

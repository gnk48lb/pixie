/**
 * A question from an extension, shown where the work stopped. Nothing is focused for the person: an
 * Enter typed into the composer as the card appears must never approve anything.
 */
import { type ReactNode, useState } from 'react'
import type { Dialog, DialogAnswer } from '../../shared/protocol.ts'
import { reportError, useSession } from '../store.ts'
import { CloseIcon, ShieldIcon } from './icons.tsx'

const REFUSAL = /^(deny|no|cancel|block|reject|abort|stop|don['’]t)\b/i

function Choice({ label, primary, onClick }: { label: ReactNode; primary?: boolean; onClick: () => void }) {
  const refusal = typeof label === 'string' && REFUSAL.test(label)
  const look = primary && !refusal ? 'bg-fg font-semibold text-bg' : `border border-[#45443f] hover:bg-hover ${refusal ? 'text-remove' : ''}`
  return (
    <button type="button" onClick={onClick} className={`min-h-[34px] max-w-full rounded-[9px] px-3.5 py-1 text-[14.5px] ${look}`}>
      {label}
    </button>
  )
}

const field =
  'w-full rounded-lg border border-[#45443f] bg-bg px-3 py-2 text-[14.5px] outline-none focus-visible:border-ring'

export function DialogCard({ dialog, count }: { dialog: Dialog; count: number }) {
  const [value, setValue] = useState(dialog.method === 'editor' ? (dialog.prefill ?? '') : '')
  const session = useSession()
  const answer = (reply: DialogAnswer) => void window.pixie.answerDialog(session, dialog.id, reply).catch(reportError)
  const cancel = () => answer({ cancelled: true })

  // Extensions often put the thing being asked about under a one-line question.
  const [heading = '', ...rest] = dialog.title.split('\n')
  const body = rest.join('\n').replace(/^\s*\n|\s+$/g, '')

  return (
    <div
      role="group"
      aria-label={heading}
      className="mt-3 rounded-xl border border-[#54472a] bg-[#1d1b16] px-4 py-3.5"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.stopPropagation()
        cancel()
      }}
    >
      <div className="mb-2 flex items-start gap-2 font-semibold text-bright">
        <span className="mt-[3px] text-warn">
          <ShieldIcon />
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{heading}</span>
        {count > 1 && <span className="font-normal text-faint">1 of {count}</span>}
        <button aria-label="Dismiss" title="Dismiss" onClick={cancel} className="mt-[3px] flex size-5 items-center justify-center rounded text-faint hover:text-fg">
          <CloseIcon />
        </button>
      </div>
      {body && (
        <pre className="code mb-2.5 max-h-60 overflow-auto rounded-lg border border-[#2f2f2d] bg-bg px-3 py-[7px] whitespace-pre-wrap [overflow-wrap:anywhere]">
          {body}
        </pre>
      )}

      {dialog.method === 'select' &&
        (dialog.options.length <= 4 ? (
          <div className="flex flex-wrap gap-2">
            {dialog.options.map((option, at) => (
              <Choice key={at} label={option.label} primary={at === 0} onClick={() => answer({ value: option.value })} />
            ))}
          </div>
        ) : (
          <ul className="max-h-64 overflow-y-auto">
            {dialog.options.map((option, at) => (
              <li key={at}>
                <button onClick={() => answer({ value: option.value })} className="w-full rounded-lg px-3 py-1 text-left text-[14.5px] hover:bg-hover">
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        ))}

      {dialog.method === 'confirm' && (
        <>
          {dialog.message && <p className="mb-3 text-[14.5px] whitespace-pre-wrap text-soft">{dialog.message}</p>}
          <div className="flex gap-2">
            <Choice label="Yes" primary onClick={() => answer({ confirmed: true })} />
            <Choice label="No" onClick={() => answer({ confirmed: false })} />
          </div>
        </>
      )}

      {(dialog.method === 'input' || dialog.method === 'editor') && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            answer({ value })
          }}
        >
          {dialog.method === 'input' ? (
            <input aria-label={heading} className={field} placeholder={dialog.placeholder} value={value} onChange={(event) => setValue(event.target.value)} />
          ) : (
            <textarea aria-label={heading} className={`${field} code`} rows={8} value={value} onChange={(event) => setValue(event.target.value)} />
          )}
          <div className="mt-2.5 flex gap-2">
            <Choice label={dialog.method === 'input' ? 'OK' : 'Save'} primary onClick={() => answer({ value })} />
            <Choice label="Cancel" onClick={cancel} />
          </div>
        </form>
      )}
    </div>
  )
}

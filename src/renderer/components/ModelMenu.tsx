/** The model and thinking level of the session, and the menu that changes them. */
import { useEffect, useRef, useState } from 'react'
import { formatCount } from '../../shared/format.ts'
import type { ModelOption, SessionInfo } from '../../shared/protocol.ts'
import { reportError, useSession } from '../store.ts'
import { CheckIcon } from './icons.tsx'

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function ModelMenu({ info }: { info: SessionInfo }) {
  const session = useSession()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [choices, setChoices] = useState<{ models: ModelOption[]; levels: string[] } | null>(null)
  const [open, setOpen] = useState(false)
  const { model, thinkingLevel } = info

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current!.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const toggle = () => {
    if (open) return setOpen(false)
    setChoices(null)
    setOpen(true)
    window.pincers.models(session).then(setChoices, (error) => {
      setOpen(false)
      reportError(error)
    })
  }
  // The focus goes back where it was, or a keyboard user would lose their place.
  const close = () => {
    setOpen(false)
    button.current!.focus()
  }
  const choose = (change: Promise<void>) => {
    close()
    change.catch(reportError)
  }

  const providers = [...new Set(choices?.models.map((each) => each.provider))]
  return (
    <div
      ref={root}
      className="relative flex min-w-0"
      // Escape closes the menu; it must not go on to stop the run.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        close()
      }}
    >
      <button ref={button} aria-haspopup="true" aria-expanded={open} onClick={toggle} className="flex min-w-0 gap-[9px] rounded-md px-1.5 hover:bg-hover hover:text-fg">
        <span className="max-w-80 truncate" title={model ? `${model.provider}/${model.id}` : undefined}>
          {model ? `${model.name} · ${model.provider}` : 'No model'}
        </span>
        {model && thinkingLevel && <span className="text-faint">{capitalize(thinkingLevel)}</span>}
      </button>
      {open && (
        <div role="group" aria-label="Model and thinking" className="absolute right-0 bottom-full z-10 mb-2 w-max max-w-[min(520px,80vw)] min-w-80 rounded-xl border border-[#343332] bg-menu p-1.5 text-fg shadow-[0_12px_32px_rgba(0,0,0,.45)]">
          <div className="max-h-[min(320px,45vh)] overflow-y-auto">
            {!choices && <p className="px-2.5 py-1 text-[13px] text-faint">Loading…</p>}
            {choices?.models.length === 0 && <p className="px-2.5 py-1 text-[13px] whitespace-normal text-faint">No models are set up.</p>}
            {providers.map((provider) => (
              <div key={provider}>
                <div className="px-2.5 py-0.5 text-[12px] text-faint">{provider}</div>
                {choices!.models
                  .filter((each) => each.provider === provider)
                  .map((each) => {
                    const current = model?.provider === each.provider && model.id === each.id
                    return (
                      <button
                        key={each.id}
                        aria-pressed={current}
                        onClick={() => choose(window.pincers.setModel(session, each.provider, each.id))}
                        className="flex h-[30px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left hover:bg-hover"
                      >
                        <span className="min-w-0 truncate">{each.name}</span>
                        <span className="shrink-0 text-[12px] text-faint">{formatCount(each.contextWindow)}</span>
                        {current && (
                          <span className="ml-auto text-ring">
                            <CheckIcon />
                          </span>
                        )}
                      </button>
                    )
                  })}
              </div>
            ))}
          </div>
          {choices && choices.levels.length > 1 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[#333331] px-1 pt-1.5">
              <span className="mr-1.5 pl-1.5 text-[13px] text-faint">Thinking</span>
              {choices.levels.map((level) => (
                <button
                  key={level}
                  aria-pressed={level === thinkingLevel}
                  onClick={() => choose(window.pincers.setThinkingLevel(session, level))}
                  className={`h-7 flex-1 rounded-[7px] px-1.5 text-[13px] ${level === thinkingLevel ? 'bg-[#34342f] text-bright' : 'text-muted hover:bg-hover'}`}
                >
                  {level}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

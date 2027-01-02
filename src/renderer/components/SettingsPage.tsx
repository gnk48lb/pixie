/** Pincers' own settings. It lies over the conversation; the session list stays in reach. */
import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { ModelOption, Settings, SettingsChange } from '../../shared/protocol.ts'
import { BASE_TEXT_SIZE, SCALES, TEXT_SIZES, type Width } from '../../shared/settings.ts'
import { reportError, useWorkspace } from '../store.ts'
import { CloseIcon } from './icons.tsx'

const button = 'h-8 shrink-0 rounded-[9px] bg-[#373736] px-3.5 text-[14px] hover:bg-[#424240]'
const WIDTH_NAMES: Record<Width, string> = { narrow: 'Narrow', default: 'Default', wide: 'Wide', full: 'Full width' }

const change = (request: SettingsChange) => void window.pincers.changeSettings(request).catch(reportError)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-6">
      <h2 className="mb-2 text-[13px] text-faint">{title}</h2>
      <div className="divide-y divide-line rounded-xl border border-line px-4">{children}</div>
    </section>
  )
}

/** One setting: what it is on the left, its controls on the right, or under it when there is no room. */
function Row({ name, hint, below, children }: { name: string; hint: string; below?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5">
      <div className="min-w-0 flex-[1_1_260px]">
        <h3 className="text-bright">{name}</h3>
        <p className="text-[13px] text-faint">{hint}</p>
        {below}
      </div>
      <div className="flex max-w-full gap-2">{children}</div>
    </div>
  )
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={`${button} max-w-full min-w-40`}>
      {children}
    </select>
  )
}

function TitleModel({ chosen }: { chosen: Settings['titleModel'] }) {
  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    window.pincers.titleModels().then(setModels, (error: Error) => setFailure(error.message))
  }, [])

  const at = (models ?? []).findIndex((model) => model.provider === chosen?.provider && model.id === chosen.id)
  const providers = [...new Set((models ?? []).map((model) => model.provider))]
  return (
    <Row
      name="Title model"
      hint="Names a new session from its first message. A small, fast one is enough."
      below={failure && <p className="mt-1.5 text-[13px] text-warn [overflow-wrap:anywhere]">Could not list the models: {failure}</p>}
    >
      <Select
        label="Title model"
        value={!chosen ? '' : at >= 0 ? String(at) : 'gone'}
        onChange={(value) => change({ titleModel: value === '' ? null : models![Number(value)]! })}
      >
        <option value="">Same as the session</option>
        {chosen && at < 0 && (
          <option value="gone" disabled>
            {chosen.id}
            {models ? ' (not available)' : ''}
          </option>
        )}
        {providers.map((provider) => (
          <optgroup key={provider} label={provider}>
            {models!.map(
              (model, index) =>
                model.provider === provider && (
                  <option key={model.id} value={String(index)}>
                    {model.name}
                  </option>
                ),
            )}
          </optgroup>
        ))}
      </Select>
    </Row>
  )
}

export function SettingsPage({ onClose }: { onClose: () => void }) {
  const { prefs } = useWorkspace()
  const page = useRef<HTMLDivElement>(null)
  // Typing must not go anywhere out of sight.
  useEffect(() => page.current!.focus(), [])
  useEffect(() => {
    // Heard from wherever the focus is: a notice that is dismissed, say, leaves it nowhere.
    const onKey = (event: KeyboardEvent) => {
      // A menu, a question and the search box have their own use for Escape.
      if (event.key === 'Escape' && !(event.target as Element).closest('dialog, [role="menu"], input')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      ref={page}
      role="region"
      aria-label="Settings"
      tabIndex={-1}
      className="absolute inset-0 overflow-y-auto bg-bg outline-none"
    >
      <div className="mx-auto max-w-[720px] px-6 py-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[20px] font-semibold text-bright">Settings</h1>
          <button
            aria-label="Close settings"
            title="Close (Esc)"
            onClick={onClose}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-faint hover:bg-hover hover:text-fg"
          >
            <CloseIcon />
          </button>
        </div>
        {prefs && (
          <>
            <Section title="Appearance">
              <Row name="Interface scale" hint="Everything in the window. Ctrl with + or − steps it, Ctrl+0 puts it back.">
                <Select label="Interface scale" value={String(prefs.scale)} onChange={(value) => change({ scale: Number(value) })}>
                  {SCALES.map((scale) => (
                    <option key={scale} value={String(scale)}>
                      {Math.round(scale * 100)}%
                    </option>
                  ))}
                </Select>
              </Row>
              <Row name="Text size" hint="In the conversation and the message box.">
                <Select label="Text size" value={String(prefs.textSize)} onChange={(value) => change({ textSize: Number(value) })}>
                  {TEXT_SIZES.map((size) => (
                    <option key={size} value={String(size)}>
                      {size} px{size === BASE_TEXT_SIZE ? ' (default)' : ''}
                    </option>
                  ))}
                </Select>
              </Row>
              <Row name="Conversation width" hint="How wide the conversation and the message box may get.">
                <Select label="Conversation width" value={prefs.width} onChange={(value) => change({ width: value as Width })}>
                  {Object.entries(WIDTH_NAMES).map(([width, name]) => (
                    <option key={width} value={width}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Row>
            </Section>
            <Section title="Sessions">
              <TitleModel chosen={prefs.titleModel} />
              <Row
                name="Export folder"
                hint="Where “Export” in the session list saves its files."
                below={<p className="mt-1.5 font-mono text-[13px] text-soft [overflow-wrap:anywhere]">{prefs.exportDir ?? 'Not set'}</p>}
              >
                <button onClick={() => void window.pincers.chooseExportDir().catch(reportError)} className={button}>
                  Choose folder
                </button>
                {prefs.exportDir && (
                  <button onClick={() => void window.pincers.openExportDir().catch(reportError)} className={button}>
                    Open
                  </button>
                )}
              </Row>
            </Section>
          </>
        )}
      </div>
    </div>
  )
}

import { useEffect } from 'react'
import type { Toast } from '../../shared/view.ts'
import { dispatch, reportError } from '../store.ts'
import { CloseIcon } from './icons.tsx'

const LIFETIME = { info: 5_000, warning: 9_000, error: 15_000 }
/** Long enough to read a path and reach for the button. */
const WITH_FILE = 15_000
const BORDER = { info: 'border-line-strong', warning: 'border-[#54472a]', error: 'border-[#5a2c2e]' }

function Notice({ session, toast }: { session: string | null; toast: Toast }) {
  const close = () => dispatch(session, [{ type: 'toast-gone', id: toast.id }])
  useEffect(() => {
    const timer = setTimeout(close, toast.file ? WITH_FILE : LIFETIME[toast.level])
    return () => clearTimeout(timer)
    // The timer belongs to the notice, not to each render.
  }, [toast.id])
  return (
    <div
      role={toast.level === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start gap-2 rounded-xl border bg-menu px-3.5 py-2.5 text-[14px] shadow-[0_8px_24px_rgba(0,0,0,.4)] ${BORDER[toast.level]}`}
    >
      <div className="min-w-0 flex-1">
        <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{toast.text}</span>
        {toast.file && (
          <button
            onClick={() => void window.pincers.showExport(toast.file!).catch(reportError)}
            className="mt-2 flex h-7 items-center rounded-lg bg-[#373736] px-2.5 text-[13px] hover:bg-[#424240]"
          >
            Open folder
          </button>
        )}
      </div>
      <button aria-label="Dismiss notice" onClick={close} className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded text-faint hover:text-fg">
        <CloseIcon />
      </button>
    </div>
  )
}

/** The notices of the session on screen and of Pincers itself. */
export function Toasts({ session, toasts, shell }: { session: string | null; toasts: Toast[]; shell: Toast[] }) {
  return (
    <div className="pointer-events-none fixed top-12 right-3 z-20 flex w-[min(360px,calc(100vw-24px))] flex-col gap-2">
      {shell.map((toast) => (
        <Notice key={`shell:${toast.id}`} session={null} toast={toast} />
      ))}
      {toasts.map((toast) => (
        <Notice key={`${session}:${toast.id}`} session={session} toast={toast} />
      ))}
    </div>
  )
}

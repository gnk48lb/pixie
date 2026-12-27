import { useEffect } from 'react'
import type { Toast } from '../../shared/view.ts'
import { dispatch } from '../store.ts'
import { CloseIcon } from './icons.tsx'

const LIFETIME = { info: 5_000, warning: 9_000, error: 15_000 }
const BORDER = { info: 'border-line-strong', warning: 'border-[#54472a]', error: 'border-[#5a2c2e]' }

function Notice({ toast }: { toast: Toast }) {
  const close = () => dispatch([{ type: 'toast-gone', id: toast.id }])
  useEffect(() => {
    const timer = setTimeout(close, LIFETIME[toast.level])
    return () => clearTimeout(timer)
    // The timer belongs to the notice, not to each render.
  }, [toast.id])
  return (
    <div
      role={toast.level === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex items-start gap-2 rounded-xl border bg-menu px-3.5 py-2.5 text-[14px] shadow-[0_8px_24px_rgba(0,0,0,.4)] ${BORDER[toast.level]}`}
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{toast.text}</span>
      <button aria-label="Dismiss notice" onClick={close} className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded text-faint hover:text-fg">
        <CloseIcon />
      </button>
    </div>
  )
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed top-12 right-3 z-20 flex w-[min(360px,calc(100vw-24px))] flex-col gap-2">
      {toasts.map((toast) => (
        <Notice key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

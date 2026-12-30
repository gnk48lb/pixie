/** A question before something that cannot be undone, over the whole window. */
import { type ReactNode, useEffect, useRef } from 'react'

interface Props {
  title: string
  action: string
  onConfirm: () => void
  onCancel: () => void
  children: ReactNode
}

const button = 'h-8 rounded-[9px] px-3.5 text-[14px] font-medium'

export function ConfirmDialog({ title, action, onConfirm, onCancel, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // The native modal dialog keeps the focus inside and closes on Escape.
    dialog.current!.showModal()
    confirm.current!.focus()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      // A click on the dimmed window around the card.
      onClick={(event) => event.target === dialog.current && onCancel()}
      className="m-auto w-[400px] max-w-[calc(100vw-32px)] rounded-[14px] border border-[#3a3a39] bg-[#20201f] p-0 text-fg backdrop:bg-black/60"
    >
      <div className="p-6">
        <h2 className="text-[16px] font-semibold text-bright">{title}</h2>
        <p className="mt-1.5 text-[14px] leading-[20px] text-soft [overflow-wrap:anywhere]">{children}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button onClick={onCancel} className={`${button} bg-[#373736] hover:bg-[#424240]`}>
            Cancel
          </button>
          <button
            ref={confirm}
            onClick={onConfirm}
            className={`${button} bg-[#d03b3b] text-white outline-offset-2 hover:bg-[#dd4a4a] focus:outline-2 focus:outline-[#d03b3b]`}
          >
            {action}
          </button>
        </div>
      </div>
    </dialog>
  )
}

/** The message box: Enter sends (or steers a running agent), Alt+Enter queues, Esc stops. */
import { type ClipboardEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SendMode, SlashCommand } from '../../shared/protocol.ts'
import { ACCEPT, dataUrl, type Images } from '../images.ts'
import { reportError, useSession } from '../store.ts'
import { CloseIcon, PlusIcon, SendIcon, StopIcon } from './icons.tsx'

interface Props {
  text: string
  setText: (update: string | ((current: string) => string)) => void
  images: Images
  running: boolean
  disabled: boolean
  imageInput: boolean
  onStop: () => void
}

/** Commands matching a `/name` being typed, names that start with it first. */
function useCommandMenu(text: string, session: string) {
  const query = /^\/(\S*)$/.exec(text)?.[1]?.toLowerCase()
  const typing = query !== undefined
  const [commands, setCommands] = useState<SlashCommand[]>([])
  const [dismissed, setDismissed] = useState(false)
  const [selected, setSelected] = useState(0)

  useEffect(() => {
    if (!typing) {
      setDismissed(false)
      return
    }
    // Asked for each time: extensions and prompts can change while pi runs.
    window.pincers.commands(session).then(setCommands, () => {})
  }, [typing, session])
  useEffect(() => setSelected(0), [query])

  const matches =
    typing && !dismissed
      ? commands
          .filter((command) => command.name.toLowerCase().includes(query))
          .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query)))
      : []

  return {
    query,
    matches,
    selected: Math.min(selected, Math.max(matches.length - 1, 0)),
    move: (step: number) => setSelected((at) => (at + step + matches.length) % matches.length),
    select: setSelected,
    dismiss: () => setDismissed(true),
  }
}

export function Composer({ text, setText, images, running, disabled, imageInput, onStop }: Props) {
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const session = useSession()
  const menu = useCommandMenu(text, session)
  const hasContent = text.trim() !== '' || images.list.length > 0

  useLayoutEffect(() => {
    const element = area.current!
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`
  }, [text])
  useEffect(() => area.current?.focus(), [])
  useEffect(() => {
    list.current?.children[menu.selected]?.scrollIntoView({ block: 'nearest' })
  }, [menu.selected])

  const submit = async (mode: SendMode) => {
    if (!hasContent || disabled) return
    const message = text.trim()
    const sent = images.take()
    setText('')
    try {
      await window.pincers.send(session, message, sent.map(({ data, mimeType }) => ({ data, mimeType })), mode)
    } catch (error) {
      reportError(error)
      setText((current) => current || message)
      images.restore(sent)
    }
  }

  const complete = (command: SlashCommand) => {
    setText(`/${command.name} `)
    area.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // An input method composing Chinese uses Enter to accept, not to send.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const command = menu.matches[menu.selected]
    if (command) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        menu.move(event.key === 'ArrowDown' ? 1 : -1)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        menu.dismiss()
        return
      }
      const exact = command.name.toLowerCase() === menu.query
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !exact)) {
        event.preventDefault()
        complete(command)
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit(event.altKey ? 'followUp' : 'steer')
    } else if (event.key === 'Escape' && running) {
      event.preventDefault()
      onStop()
    }
  }

  const onPaste = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'))
    if (files.length === 0) return
    event.preventDefault()
    images.add(files)
  }

  return (
    <div className="relative">
      {menu.matches.length > 0 && (
        <ul
          ref={list}
          role="listbox"
          aria-label="Commands"
          className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-[min(320px,45vh)] overflow-y-auto rounded-xl border border-[#343332] bg-menu p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.45)]"
        >
          {menu.matches.map((command, at) => (
            <li key={`${command.source}:${command.name}`} role="option" aria-selected={at === menu.selected}>
              <button
                // Not on click: the text box must keep the focus.
                onMouseDown={(event) => {
                  event.preventDefault()
                  complete(command)
                }}
                onMouseMove={() => menu.select(at)}
                className={`flex h-[31px] w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-left whitespace-nowrap ${at === menu.selected ? 'bg-hover' : ''}`}
              >
                <span className="min-w-32 shrink-0 font-mono text-[13px]">/{command.name}</span>
                <span className="min-w-0 truncate text-[13px] text-muted">{command.description}</span>
                <span className="ml-auto shrink-0 text-[12px] text-faint">{command.source}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-[14px] border border-line-strong bg-raised">
        {images.list.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {images.list.map((image) => (
              <div key={image.id} className="relative">
                <img src={dataUrl(image)} alt="Attachment" className="h-16 max-w-32 rounded-lg border border-line object-cover" />
                <button
                  aria-label="Remove image"
                  title="Remove"
                  onClick={() => images.remove(image.id)}
                  className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-line-strong bg-menu text-muted hover:text-fg"
                >
                  <CloseIcon size={11} />
                </button>
              </div>
            ))}
            {!imageInput && <p className="w-full text-[13px] text-warn">The current model does not accept images.</p>}
          </div>
        )}
        <div className="flex items-end gap-[9px] py-[5px] pr-2.5 pl-[9px]">
          <button
            aria-label="Attach images"
            title="Attach images"
            onClick={() => picker.current?.click()}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-[#b4b2ad] hover:bg-hover hover:text-fg"
          >
            <PlusIcon />
          </button>
          <input
            ref={picker}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              images.add([...(event.target.files ?? [])])
              event.target.value = ''
              area.current?.focus()
            }}
          />
          <textarea
            ref={area}
            rows={1}
            aria-label="Message"
            value={text}
            placeholder={running ? 'Steer the agent  ·  Alt+Enter to queue a follow-up' : 'Type / for commands'}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="min-h-8 min-w-0 flex-1 resize-none bg-transparent py-[5px] outline-none placeholder:text-faint"
          />
          {running ? (
            <button aria-label="Stop" title="Stop (Esc)" onClick={onStop} className="mb-px flex size-[30px] shrink-0 items-center justify-center rounded-full bg-fg text-bg">
              <StopIcon />
            </button>
          ) : (
            hasContent && (
              <button aria-label="Send" title="Send (Enter)" disabled={disabled} onClick={() => void submit('steer')} className="mb-px flex size-[30px] shrink-0 items-center justify-center rounded-full bg-fg text-bg disabled:opacity-50">
                <SendIcon />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  )
}

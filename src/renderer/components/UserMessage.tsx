import { memo, useState } from 'react'
import type { ImageAttachment } from '../../shared/protocol.ts'
import { dataUrl } from '../images.ts'
import { MessageFooter } from './MessageFooter.tsx'

interface Props {
  text: string
  images: ImageAttachment[]
  at: number | undefined
}

export const UserMessage = memo(function UserMessage({ text, images, at }: Props) {
  const long = text.length > 1200 || text.split('\n').length > 12
  const [open, setOpen] = useState(false)
  return (
    // As wide as the conversation, so that the footer shows wherever the pointer is on this row.
    <div data-turn="own" className="group/turn mt-1 mb-1 flex flex-col items-end gap-0.5">
      <div className="flex max-w-[72%] flex-col items-end gap-2">
        {images.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {images.map((image, index) => (
              <img key={index} src={dataUrl(image)} alt="Attached image" className="max-h-44 max-w-64 rounded-xl border border-line" />
            ))}
          </div>
        )}
        {text && (
          <div className="max-w-full rounded-2xl bg-bubble px-[15px] py-[9px]">
            <div className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !open ? 'max-h-60 overflow-hidden' : ''}`}>
              {text}
            </div>
            {long && (
              <button className="mt-1 text-[13px] text-muted select-none hover:text-fg" onClick={() => setOpen(!open)}>
                {open ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        )}
      </div>
      <MessageFooter own at={at} text={text} />
    </div>
  )
})

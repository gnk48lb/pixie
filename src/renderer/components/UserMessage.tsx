import { memo, useState } from 'react'
import type { ImageAttachment } from '../../shared/protocol.ts'
import { dataUrl } from '../images.ts'

export const UserMessage = memo(function UserMessage({ text, images }: { text: string; images: ImageAttachment[] }) {
  const long = text.length > 1200 || text.split('\n').length > 12
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-1 mb-3.5 flex max-w-[72%] flex-col items-end gap-2 self-end">
      {images.length > 0 && (
        <div className="flex flex-wrap justify-end gap-2">
          {images.map((image, at) => (
            <img key={at} src={dataUrl(image)} alt="Attached image" className="max-h-44 max-w-64 rounded-xl border border-line" />
          ))}
        </div>
      )}
      {text && (
        <div className="max-w-full rounded-2xl bg-bubble px-[15px] py-[9px]">
          <div className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !open ? 'max-h-60 overflow-hidden' : ''}`}>
            {text}
          </div>
          {long && (
            <button className="mt-1 text-[13.5px] text-muted hover:text-fg" onClick={() => setOpen(!open)}>
              {open ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      )}
    </div>
  )
})

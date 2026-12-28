/** Images pasted, dropped or picked for the next message. */
import { useCallback, useEffect } from 'react'
import type { ImageAttachment } from '../shared/protocol.ts'
import { reportError, useKept } from './store.ts'

export interface Attachment extends ImageAttachment {
  id: number
}

const ACCEPTED = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const ACCEPT = ACCEPTED.join(',')
const MAX_BYTES = 20 * 1024 * 1024
const MAX_COUNT = 10

export const dataUrl = (image: ImageAttachment): string => `data:${image.mimeType};base64,${image.data}`

function read(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1]!)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export interface Images {
  list: Attachment[]
  add(files: File[]): void
  remove(id: number): void
  take(): Attachment[]
  restore(images: Attachment[]): void
}

let nextId = 1
const none: Attachment[] = []

/** The images waiting in one session's message box. */
export function useImages(session: string): Images {
  const [list, setList] = useKept(`${session}:images`, none)

  const add = useCallback((files: File[]) => {
    for (const file of files) {
      if (!ACCEPTED.includes(file.type)) reportError(`${file.name || 'File'}: only PNG, JPEG, GIF and WebP images`)
      else if (file.size > MAX_BYTES) reportError(`${file.name || 'Image'} is larger than 20 MB`)
      else {
        read(file).then((data) => {
          const image = { id: nextId++, data, mimeType: file.type }
          setList((current) => (current.length < MAX_COUNT ? [...current, image] : current))
        }, reportError)
      }
    }
  }, [setList])

  return {
    list,
    add,
    remove: (id) => setList((current) => current.filter((image) => image.id !== id)),
    take: () => {
      setList([])
      return list
    },
    restore: (images) => setList((current) => [...images, ...current]),
  }
}

/** Accepts files dropped anywhere in the window, so a near miss does not open the image instead. */
export function useFileDrop(add: (files: File[]) => void): void {
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    const drop = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])]
      if (files.length === 0) return
      event.preventDefault()
      add(files)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [add])
}

import type { CSSProperties } from 'react'
import { BASE_TEXT_SIZE, DEFAULT_LOOK, WIDTHS } from '../shared/settings.ts'
import { useWorkspace } from './store.ts'

/**
 * The conversation and the box under it: as wide as chosen, with the text as large as chosen. The zoom
 * scales the element's own lengths too, so its width is divided by it.
 */
export function useColumn(padding = 0): CSSProperties {
  const { textSize, width } = useWorkspace().prefs ?? DEFAULT_LOOK
  const zoom = textSize / BASE_TEXT_SIZE
  const most = WIDTHS[width]
  return { zoom, maxWidth: most === null ? 'none' : most / zoom + padding }
}

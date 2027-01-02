/** What the settings page offers, shared by the window that shows it and the process that keeps it. */

/** Zoom of the whole window, 1 being 100 %. */
export const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75]
/** In px; the conversation was drawn with 15. */
export const TEXT_SIZES = [13, 14, 15, 16, 17, 18, 20]
export const BASE_TEXT_SIZE = 15
/** The widest the conversation and the message box get, in px. Null is as wide as there is room. */
export const WIDTHS = { narrow: 640, default: 768, wide: 960, full: null } as const
export type Width = keyof typeof WIDTHS

export interface Look {
  scale: number
  textSize: number
  width: Width
}

export const DEFAULT_LOOK: Look = { scale: 1, textSize: BASE_TEXT_SIZE, width: 'default' }

/** `base` with whatever of `change` is one of the choices. */
export function withLook(base: Look, change: unknown): Look {
  const { scale, textSize, width } = (change ?? {}) as Partial<Look>
  return {
    scale: SCALES.includes(scale!) ? scale! : base.scale,
    textSize: TEXT_SIZES.includes(textSize!) ? textSize! : base.textSize,
    width: typeof width === 'string' && Object.hasOwn(WIDTHS, width) ? width : base.width,
  }
}

/** The next scale up or down; the same at either end. */
export function stepScale(scale: number, by: 1 | -1): number {
  return (by > 0 ? SCALES.find((each) => each > scale) : SCALES.findLast((each) => each < scale)) ?? scale
}

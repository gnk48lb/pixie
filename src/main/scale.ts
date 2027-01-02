/** The zoom of the window, and the strip at its top where the system draws the window buttons. */
import type { BrowserWindow } from 'electron'

/** As high as the title bar under it, which is zoomed with the page. */
export const titleBarOverlay = (scale: number) => ({ color: '#151515', symbolColor: '#b4b2ad', height: Math.round(36 * scale) })

export function applyScale(window: BrowserWindow, scale: number): void {
  window.webContents.setZoomFactor(scale)
  window.setTitleBarOverlay(titleBarOverlay(scale))
}

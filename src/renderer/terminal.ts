/** The built-in terminal's screens. They outlive the panel, so putting it away loses nothing. */
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { reportError } from './store.ts'

export interface Screen {
  xterm: Terminal
  fit: FitAddon
  /** What xterm draws in. It moves into the panel and out again. */
  element: HTMLDivElement
  /** The session last shown here: its folder is where a new shell starts. */
  session: string
  ended: boolean
}

const screens = new Map<string, Screen>()

const FONT = "'JetBrains Mono', 'Cascadia Mono', Consolas, 'NSimSun', 'SimSun', monospace"

const theme = {
  background: '#1a1a19',
  foreground: '#e9e8e4',
  cursor: '#0099ff',
  cursorAccent: '#1a1a19',
  selectionBackground: '#34537a',
  black: '#2c2c2a',
  red: '#f09a9a',
  green: '#9fd472',
  yellow: '#e0b064',
  blue: '#6da7ec',
  magenta: '#c79bf0',
  cyan: '#6cc7c1',
  white: '#c3c2b7',
  brightBlack: '#8e8c86',
  brightRed: '#ffb4b4',
  brightGreen: '#b8e792',
  brightYellow: '#f2c87e',
  brightBlue: '#93c1f7',
  brightMagenta: '#dab6f8',
  brightCyan: '#8fdcd7',
  brightWhite: '#f0efec',
}

function screen(id: string): Screen {
  const known = screens.get(id)
  if (known) return known
  const xterm = new Terminal({
    fontFamily: FONT,
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    theme,
  })
  const fit = new FitAddon()
  xterm.loadAddon(fit)
  const element = document.createElement('div')
  element.className = 'size-full'
  const created: Screen = { xterm, fit, element, session: '', ended: false }
  screens.set(id, created)
  xterm.onData((data) => {
    if (!created.ended) return void window.pincers.writeTerminal(id, data).catch(reportError)
    if (data !== '\r') return
    created.ended = false
    window.pincers.openTerminal(created.session, xterm.cols, xterm.rows).catch(reportError)
  })
  xterm.onResize(({ cols, rows }) => void window.pincers.resizeTerminal(id, cols, rows).catch(reportError))
  xterm.attachCustomKeyEventHandler((event) => {
    if (!event.ctrlKey || event.altKey) return true
    // The app's own shortcuts.
    if (event.code === 'Backquote' || (event.shiftKey && event.code === 'KeyD')) return false
    // As in Windows Terminal: Ctrl+V pastes, and Ctrl+C copies when something is selected.
    if (event.code === 'KeyV') return false
    if (event.code === 'KeyC' && (event.shiftKey || xterm.hasSelection())) {
      if (event.type === 'keydown') {
        void navigator.clipboard.writeText(xterm.getSelection())
        xterm.clearSelection()
      }
      event.preventDefault()
      return false
    }
    return true
  })
  return created
}

window.pincers.onTerminal(({ id, data, exit }) => {
  const target = screen(id)
  if (data !== undefined) target.xterm.write(data)
  if (exit !== undefined) {
    target.ended = true
    const code = exit ? ` with code ${exit}` : ''
    target.xterm.write(`\r\n\x1b[2m[The shell ended${code}. Press Enter to start another.]\x1b[0m\r\n`)
  }
})

/**
 * How many columns and rows fit into `container`. A shell is started at that size: one resized just
 * after it started redraws its prompt and leaves a piece of the old one behind.
 */
function sizeFor(container: HTMLElement): { cols: number; rows: number } {
  const probe = new Terminal({ fontFamily: FONT, fontSize: 12 })
  const fit = new FitAddon()
  probe.loadAddon(fit)
  const element = container.appendChild(document.createElement('div'))
  element.className = 'size-full'
  probe.open(element)
  const size = fit.proposeDimensions()
  probe.dispose()
  element.remove()
  return size?.cols && size.rows ? size : { cols: 80, rows: 24 }
}

/** Puts the shell of the session's folder into `container`, starting one when there is none. */
export async function attach(session: string, container: HTMLElement, signal: AbortSignal): Promise<Screen | null> {
  // xterm measures a character once, so the bundled font has to be there before it does.
  await Promise.all([document.fonts.load('12px "JetBrains Mono"'), document.fonts.load('bold 12px "JetBrains Mono"')])
  if (signal.aborted) return null
  const { cols, rows } = sizeFor(container)
  const { id, conptyBuild } = await window.pincers.openTerminal(session, cols, rows)
  if (signal.aborted) return null
  const target = screen(id)
  target.session = session
  target.ended = false
  if (conptyBuild) target.xterm.options.windowsPty = { backend: 'conpty', buildNumber: conptyBuild }
  container.replaceChildren(target.element)
  if (!target.element.firstChild) target.xterm.open(target.element)
  target.fit.fit()
  // A resize is only reported when the size changes, and the shell may hold another.
  await window.pincers.resizeTerminal(id, target.xterm.cols, target.xterm.rows)
  return target
}

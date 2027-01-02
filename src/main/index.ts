import { join } from 'node:path'
import { app, BrowserWindow, Menu, nativeTheme, screen, session } from 'electron'
import { contextItems } from './contextMenu.ts'
import { Controller } from './controller.ts'
import { identify } from './notifier.ts'
import { applyScale, titleBarOverlay } from './scale.ts'
import { type Bounds, Store } from './store.ts'

const BACKGROUND = '#151515'

// Electron would name the data folder after the product, with its capital. A folder given on the command
// line (the end-to-end tests do) stays as given.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'pincers'))
identify()

function visible(bounds: Bounds): boolean {
  return screen.getAllDisplays().some(({ workArea }) => {
    const overlap = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x)
    return overlap > 100 && bounds.y >= workArea.y - 10 && bounds.y < workArea.y + workArea.height - 40
  })
}

function createWindow(): BrowserWindow {
  const store = new Store(join(app.getPath('userData'), 'pincers.json'))
  const saved = store.bounds
  // A scaled-up display can be smaller than the default size.
  const { workArea } = screen.getPrimaryDisplay()
  const window = new BrowserWindow({
    width: Math.min(1128, workArea.width),
    height: Math.min(800, workArea.height),
    ...(saved && visible(saved) ? saved : {}),
    minWidth: 560,
    minHeight: 420,
    show: false,
    title: 'Pincers',
    backgroundColor: BACKGROUND,
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(store.look.scale),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      zoomFactor: store.look.scale,
    },
  })
  if (saved?.maximized) window.maximize()
  window.once('ready-to-show', () => window.show())

  // The window shows Pincers' own page and nothing else.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) event.preventDefault()
  })

  window.webContents.on('context-menu', (_event, params) => {
    const items = contextItems(params)
    if (items.length > 0) Menu.buildFromTemplate(items).popup({ window })
  })

  const controller = new Controller(window, store)
  controller.register()
  // Chromium keeps a zoom of its own for each page; the setting is the one that counts.
  window.webContents.on('did-finish-load', () => applyScale(window, store.look.scale))

  // There is no application menu, so the few shortcuts worth keeping live here.
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control) return
    if (input.key === '=' || input.key === '+') controller.zoom(1)
    else if (input.key === '-') controller.zoom(-1)
    else if (input.key === '0') controller.zoom(0)
    else if (!app.isPackaged && input.shift && input.key.toLowerCase() === 'i') window.webContents.toggleDevTools()
    else return
    event.preventDefault()
  })

  let closeConfirmed = false
  window.on('close', (event) => {
    if (controller.busy && !closeConfirmed) {
      event.preventDefault()
      void controller.mayClose().then((goAhead) => {
        if (!goAhead) return
        closeConfirmed = true
        window.close()
      })
      return
    }
    store.bounds = { ...window.getNormalBounds(), maximized: window.isMaximized() }
  })
  let closing = false
  app.on('before-quit', (event) => {
    if (closing) return
    closing = true
    event.preventDefault()
    controller.close().finally(() => app.quit())
  })

  const devServer = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devServer) void window.loadURL(devServer)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let main: BrowserWindow | null = null
  app.on('second-instance', () => {
    if (main?.isMinimized()) main.restore()
    main?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    // Menus and dialogs the system draws are dark, like the window.
    nativeTheme.themeSource = 'dark'
    const allowed = (permission: string) => permission === 'clipboard-sanitized-write'
    session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(allowed(permission)))
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed(permission))
    main = createWindow()
  })
}

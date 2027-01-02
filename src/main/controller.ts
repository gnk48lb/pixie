/** Answers the renderer's requests. The sessions themselves are the hub's. */
import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, shell } from 'electron'
import type {
  DialogAnswer,
  ExportResult,
  ImageAttachment,
  ModelOption,
  OpenResult,
  PincersApi,
  SavedSession,
  SendMode,
  SessionBatch,
  SessionEvent,
  Settings,
  SettingsChange,
  ShowRequest,
  StartupInfo,
  TerminalEvent,
} from '../shared/protocol.ts'
import { stepScale, withLook } from '../shared/settings.ts'
import { exportName, markdownOf, readSaid, writeNew } from './export.ts'
import { readChanges } from './git.ts'
import { SessionHub } from './hub.ts'
import { checkNode, launch, piVersion, sessionHelper, shimDir } from './launch.ts'
import { logLine } from './log.ts'
import { listModels } from './models.ts'
import { Namer } from './naming.ts'
import { Notifier } from './notifier.ts'
import { piEnv } from './pi/env.ts'
import { agentDir, isWithin, needsTrustQuestion, pathKey } from './pi/trust.ts'
import { Reminders } from './reminders.ts'
import { applyScale } from './scale.ts'
import { cachedSessions, isSessionFile, listSavedSessions, logListing } from './sessions.ts'
import type { Store } from './store.ts'
import { Terminals } from './terminals.ts'
import type { ToastTarget } from './toast.ts'

const MAX_TEXT = 2_000_000
const MAX_IMAGES = 20
const MAX_IMAGE_DATA = 28_000_000
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/
const THINKING_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

type Handlers = {
  [Name in Exclude<keyof PincersApi, 'onEvents' | 'onTerminal' | 'onShow' | 'onSettings'>]: (
    ...args: Parameters<PincersApi[Name]>
  ) => ReturnType<PincersApi[Name]>
}

/** A terminal's width or height in characters, as the renderer measured it. */
function size(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 1000) throw new Error('Unusable terminal size')
  return value
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export class Controller {
  private namer = new Namer({ launch, env: piEnv, cwd: app.getPath('userData') })
  private hub = new SessionHub({
    launch,
    env: piEnv,
    emit: (session, events) => this.emit(session, events),
    title: (message, model) => this.namer.title(message, this.store.titleModel ?? model),
    log: (line) => logLine(join(app.getPath('userData'), 'pincers.log'), line),
  })
  private terminals = new Terminals({
    launch,
    shimDir,
    env: piEnv,
    output: (id, data) => this.sendTerminal({ id, data }),
    exit: (id, exit) => this.sendTerminal({ id, exit }),
  })
  /** Folders pi was used in or that the user picked; the renderer cannot start pi anywhere else. */
  private allowed = new Set<string>()
  /** The sessions last listed, by file. Only these can be opened or deleted. */
  private listed = new Map<string, SavedSession>()
  /** The folder pi keeps the listed sessions in. */
  private sessionRoot = ''
  /** Files deleted here, which a listing that was already running might still report. */
  private deleted = new Set<string>()
  /** The models last listed for naming. Only one of these can be chosen. */
  private titleChoices: ModelOption[] = []
  /** Files exported since the start: the ones the window may have shown in their folder. */
  private exported = new Set<string>()
  /** Saved sessions on their way to being opened, by file. */
  private opening = new Map<string, Promise<OpenResult>>()
  /** Answers to the trust question given while Pincers is running, by folder. */
  private answered = new Map<string, string[]>()
  private queue: SessionBatch[] = []
  private flushing: NodeJS.Timeout | null = null
  private asking = false
  /** Tells this start of Pincers from earlier ones: session ids begin again with each. */
  private readonly run = randomUUID()
  private notifier: Notifier
  private reminders: Reminders
  /** The window's page has asked for its start, so it is there to be told things. */
  private started = false
  private pendingShow: ShowRequest | null = null

  constructor(
    private window: BrowserWindow,
    private store: Store,
  ) {
    this.notifier = new Notifier(window, (target) => this.bringUp(target))
    this.reminders = new Reminders(
      {
        focused: () => !window.isDestroyed() && window.isFocused() && !window.isMinimized(),
        onScreen: () => this.hub.onScreen,
        show: (reminder) => {
          if (window.isDestroyed()) return
          this.notifier.show(reminder, { run: this.run, session: reminder.session, file: reminder.file })
        },
        withdraw: (key) => this.notifier.withdraw(key),
      },
      app.getPath('home'),
    )
  }

  register(): void {
    const handlers: Handlers = {
      startup: () => this.startup(),
      pickFolder: () => this.pickFolder(),
      openProject: (dir) => this.openProject(dir),
      listSessions: () => this.listSessions(),
      deleteSession: (file) => this.deleteSession(file),
      openSaved: (file) => this.openSaved(file),
      activate: async (session) => this.hub.activate(typeof session === 'string' ? session : null),
      send: (session, text, images, mode) => this.send(session, text, images, mode),
      stop: (session) => this.hub.stop(session),
      clearQueue: (session) => this.hub.clearQueue(session),
      restart: (session) => this.hub.restart(session),
      answerDialog: async (session, id, answer: DialogAnswer) => this.hub.answerDialog(session, id, answer),
      commands: (session) => this.hub.commands(session),
      models: (session) => this.hub.models(session),
      setModel: async (session, provider, modelId) => {
        if (typeof provider !== 'string' || typeof modelId !== 'string') throw new Error('Unknown model')
        await this.hub.setModel(session, provider, modelId)
      },
      setThinkingLevel: async (session, level) => {
        if (!THINKING_LEVELS.has(level)) throw new Error('Unknown thinking level')
        await this.hub.setThinkingLevel(session, level)
      },
      openTerminal: async (session, cols, rows) => this.terminals.open(this.hub.dirOf(session), size(cols), size(rows)),
      writeTerminal: async (id, data) => {
        if (typeof data === 'string' && data.length <= MAX_TEXT) this.terminals.write(id, data)
      },
      resizeTerminal: async (id, cols, rows) => this.terminals.resize(id, size(cols), size(rows)),
      changes: async (session) => readChanges(this.hub.dirOf(session), piEnv()),
      openExternal: (url) => this.openExternal(url),
      changeSettings: async (change) => this.changeSettings(change),
      chooseExportDir: async () => {
        await this.askExportDir('Choose the export folder')
      },
      openExportDir: () => this.openExportDir(),
      titleModels: async () => {
        await checkNode(launch().node)
        this.titleChoices = await listModels({ launch: launch(), env: piEnv(), cwd: app.getPath('userData') })
        return this.titleChoices
      },
      exportSession: (file) => this.exportSession(file),
      showExport: async (path) => {
        if (this.exported.has(path)) shell.showItemInFolder(path)
      },
    }
    for (const [name, handler] of Object.entries(handlers)) {
      ipcMain.handle(`pincers:${name}`, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
        if (event.senderFrame !== this.window.webContents.mainFrame) throw new Error('Unknown sender')
        return (handler as (...values: unknown[]) => unknown)(...args)
      })
    }
  }

  get busy(): boolean {
    return this.hub.busy > 0
  }

  /** Asks before closing the window cuts runs short. False means Pincers should stay. */
  async mayClose(): Promise<boolean> {
    const busy = this.hub.busy
    if (busy === 0) return true
    if (this.asking) return false
    this.asking = true
    try {
      const { response } = await dialog.showMessageBox(this.window, {
        type: 'warning',
        title: 'Pincers',
        message: 'Close Pincers?',
        detail:
          busy === 1
            ? 'pi is still working. Closing stops it.'
            : `pi is still working in ${busy} sessions. Closing stops them.`,
        buttons: ['Stop and close', 'Keep working'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      return response === 0
    } finally {
      this.asking = false
    }
  }

  async close(): Promise<void> {
    this.reminders.clear()
    await Promise.all([this.hub.closeAll(), this.terminals.closeAll(), this.namer.close()])
  }

  /** A reminder was clicked: the window comes forward and goes to that session. */
  private bringUp({ run, session, file }: ToastTarget): void {
    if (this.window.isDestroyed()) return
    if (this.window.isMinimized()) this.window.restore()
    this.window.focus()
    const request = { session: run === this.run && this.hub.has(session) ? session : null, file }
    if (this.started) this.window.webContents.send('pincers:show', request)
    else this.pendingShow = request
  }

  private async startup(): Promise<StartupInfo> {
    this.started = false
    // A reloaded window starts from nothing, so the old sessions go.
    await this.close()
    const recents = this.store.recents
    for (const dir of recents) this.allowed.add(pathKey(dir))
    // Reading the sessions can take long after a restart of the computer; the last list is shown meanwhile.
    const cached = cachedSessions(this.sessionCache())
    this.remember(cached)
    const info = { recents, piVersion: piVersion(), saved: cached.sessions, show: this.pendingShow, settings: this.settings() }
    this.pendingShow = null
    this.started = true
    return info
  }

  private sessionCache(): string {
    return join(app.getPath('userData'), 'sessions-cache.json')
  }

  private remember({ sessions, root }: { sessions: SavedSession[]; root: string }): void {
    this.listed = new Map(sessions.map((session) => [session.file, session]))
    // Where a saved session can be resumed, a new one can be started.
    for (const session of sessions) this.allowed.add(pathKey(session.dir))
    this.sessionRoot = root
  }

  private async pickFolder(): Promise<string | null> {
    const result = await dialog.showOpenDialog(this.window, {
      title: 'Open a project folder',
      properties: ['openDirectory'],
    })
    const dir = result.filePaths[0]
    if (result.canceled || !dir) return null
    this.allowed.add(pathKey(dir))
    return dir
  }

  private async openProject(dir: string): Promise<OpenResult> {
    if (typeof dir !== 'string' || !this.allowed.has(pathKey(dir))) throw new Error('Unknown folder')
    return this.open(dir)
  }

  private async listSessions(): Promise<SavedSession[]> {
    const { sessions, root, stats } = await listSavedSessions({
      node: launch().node,
      ...sessionHelper('list-sessions'),
      env: piEnv(),
      cache: this.sessionCache(),
    })
    logListing(join(app.getPath('userData'), 'sessions.log'), stats)
    const current = sessions.filter((session) => !this.deleted.has(session.file))
    this.remember({ sessions: current, root })
    return current
  }

  /** Deletes a saved session's file for good. Returns the open sessions that were closed for it. */
  private async deleteSession(file: string): Promise<string[]> {
    const session = typeof file === 'string' ? this.listed.get(file) : undefined
    if (!session || !isSessionFile(session.file, this.sessionRoot)) throw new Error('Unknown session')
    const closed = await this.hub.forget(session.file)
    for (const id of closed) this.reminders.forget(id)
    this.queue = this.queue.filter((batch) => !closed.includes(batch.session))
    await rm(session.file, { force: true })
    this.deleted.add(session.file)
    this.listed.delete(session.file)
    return closed
  }

  private settings(): Settings {
    return { ...this.store.look, exportDir: this.store.exportDir ?? null, titleModel: this.store.titleModel ?? null }
  }

  private sendSettings(): void {
    if (!this.window.isDestroyed()) this.window.webContents.send('pincers:settings', this.settings())
  }

  private changeSettings(change: SettingsChange): void {
    const { titleModel } = change ?? {}
    if (titleModel !== undefined) {
      const known = this.titleChoices.find((each) => each.provider === titleModel?.provider && each.id === titleModel.id)
      if (titleModel && !known) throw new Error('Unknown model')
      this.store.titleModel = known && { provider: known.provider, id: known.id }
    }
    const look = withLook(this.store.look, change)
    if (look.scale !== this.store.look.scale) applyScale(this.window, look.scale)
    this.store.look = look
    this.sendSettings()
  }

  /** Ctrl with + or − steps the interface scale; with 0 it goes back to 100 %. */
  zoom(by: 1 | -1 | 0): void {
    this.changeSettings({ scale: by === 0 ? 1 : stepScale(this.store.look.scale, by) })
  }

  /** Has the person pick the folder exports go to. Undefined when they give up. */
  private async askExportDir(title: string): Promise<string | undefined> {
    const result = await dialog.showOpenDialog(this.window, {
      title,
      defaultPath: this.store.exportDir,
      properties: ['openDirectory', 'createDirectory'],
    })
    const dir = result.filePaths[0]
    if (result.canceled || !dir) return undefined
    // Markdown files in pi's prompt or skill folders would change what pi does.
    if (isWithin(agentDir(piEnv()), dir)) throw new Error('Pincers does not write into pi’s own folder. Choose another one.')
    this.store.exportDir = dir
    this.sendSettings()
    return dir
  }

  private async openExportDir(): Promise<void> {
    const dir = this.store.exportDir
    if (!dir) return
    // Anything but a folder would be run or opened as a file.
    if (!isFolder(dir)) throw new Error(`Folder not found: ${dir}`)
    const failed = await shell.openPath(dir)
    if (failed) throw new Error(failed)
  }

  private async exportSession(file: string): Promise<ExportResult> {
    const session = typeof file === 'string' ? this.listed.get(file) : undefined
    if (!session) throw new Error('Unknown session')
    try {
      let dir = this.store.exportDir
      // There is no folder to begin with, and one that was chosen may be gone: ask, then go on.
      if (!dir || !isFolder(dir) || isWithin(agentDir(piEnv()), dir)) {
        dir = await this.askExportDir('Choose where exports go')
        if (!dir) return { ok: false, error: null }
      }
      const said = await readSaid({ node: launch().node, ...sessionHelper('read-session'), env: piEnv(), file: session.file })
      const name = exportName(session.title, session.modified)
      const path = await writeNew(dir, name, markdownOf(session.title, said))
      this.exported.add(path)
      return { ok: true, path }
    } catch (error) {
      return { ok: false, error: `Could not export: ${(error as Error).message}` }
    }
  }

  private async openSaved(file: string): Promise<OpenResult> {
    if (typeof file !== 'string') throw new Error('Unknown session')
    // A reminder can point at a session the list from the last start does not have yet.
    if (!this.listed.has(file)) await this.listSessions()
    const session = this.listed.get(file)
    if (!session) throw new Error('Unknown session')
    // pi does not lock session files: two processes writing one would split its history.
    const already = this.hub.find(session.file)
    if (already) return { ok: true, ...already }
    // pi would silently start an empty session in place of a file that is gone.
    if (!existsSync(session.file)) return { ok: false, error: 'This session’s file no longer exists.' }
    // A second click while the first is still opening must not start a second process.
    let pending = this.opening.get(session.file)
    if (!pending) {
      pending = this.open(session.dir, session.file).finally(() => this.opening.delete(session.file))
      this.opening.set(session.file, pending)
    }
    return pending
  }

  private async open(dir: string, resume?: string): Promise<OpenResult> {
    if (!isFolder(dir)) return { ok: false, error: `Folder not found: ${dir}` }
    try {
      await checkNode(launch().node)
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
    const trustArgs = await this.askTrust(dir)
    if (!trustArgs) return { ok: false, error: null }
    this.allowed.add(pathKey(dir))
    this.store.addRecent(dir)
    return { ok: true, session: this.hub.open(dir, trustArgs, resume), dir }
  }

  /** The flags to start pi with, or null when the user backs out. */
  private async askTrust(dir: string): Promise<string[] | null> {
    if (!needsTrustQuestion(dir)) return []
    const earlier = this.answered.get(pathKey(dir))
    if (earlier) return earlier
    let trusted = this.store.trustFor(dir)
    if (trusted === null) {
      const answer = await dialog.showMessageBox(this.window, {
        type: 'question',
        title: 'Pincers',
        message: 'Do you trust this folder?',
        detail:
          `${dir}\n\nIt has its own pi settings, prompts, skills or extensions. ` +
          'Trusting it lets pi load them, which can run code from this folder.',
        buttons: ['Trust', "Don't trust", 'Cancel'],
        defaultId: 1,
        cancelId: 2,
        checkboxLabel: 'Remember for this folder',
        checkboxChecked: true,
        noLink: true,
      })
      if (answer.response === 2) return null
      trusted = answer.response === 0
      if (answer.checkboxChecked) this.store.setTrust(dir, trusted)
    }
    const args = [trusted ? '--approve' : '--no-approve']
    this.answered.set(pathKey(dir), args)
    return args
  }

  private async send(session: string, text: string, images: ImageAttachment[], mode: SendMode): Promise<void> {
    const valid =
      typeof text === 'string' &&
      text.length <= MAX_TEXT &&
      (mode === 'steer' || mode === 'followUp') &&
      Array.isArray(images) &&
      images.length <= MAX_IMAGES &&
      images.every((image) => IMAGE_TYPE.test(image.mimeType) && image.data.length <= MAX_IMAGE_DATA)
    if (!valid) throw new Error('This message cannot be sent')
    await this.hub.send(
      session,
      text,
      images.map(({ data, mimeType }) => ({ data, mimeType })),
      mode,
    )
  }

  private async openExternal(url: string): Promise<void> {
    const parsed = URL.canParse(url) ? new URL(url) : null
    if (parsed?.protocol === 'http:' || parsed?.protocol === 'https:') await shell.openExternal(parsed.href)
  }

  private sendTerminal(event: TerminalEvent): void {
    if (!this.window.isDestroyed()) this.window.webContents.send('pincers:terminal', event)
  }

  private emit(session: string, events: SessionEvent[]): void {
    for (const event of events) this.reminders.see(session, event)
    const last = this.queue.at(-1)
    if (last?.session === session) last.events.push(...events)
    else this.queue.push({ session, events: [...events] })
    // Streaming sends many small records; one message per frame keeps the UI smooth.
    this.flushing ??= setTimeout(() => {
      this.flushing = null
      const batches = this.queue.splice(0)
      if (!this.window.isDestroyed()) this.window.webContents.send('pincers:events', batches)
    }, 16)
  }
}

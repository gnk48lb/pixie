/** Answers the renderer's requests. The sessions themselves are the hub's. */
import { existsSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, shell } from 'electron'
import type {
  DialogAnswer,
  ExportResult,
  ImageAttachment,
  OpenResult,
  PincersApi,
  SavedSession,
  SendMode,
  SessionBatch,
  SessionEvent,
  Settings,
  StartupInfo,
  TerminalEvent,
} from '../shared/protocol.ts'
import { exportName, markdownOf, readSaid, writeNew } from './export.ts'
import { readChanges } from './git.ts'
import { SessionHub } from './hub.ts'
import { checkNode, launch, piVersion, sessionHelper, shimDir } from './launch.ts'
import { piEnv } from './pi/env.ts'
import { agentDir, isWithin, needsTrustQuestion, pathKey } from './pi/trust.ts'
import { cachedSessions, isSessionFile, listSavedSessions, logListing } from './sessions.ts'
import type { Store } from './store.ts'
import { Terminals } from './terminals.ts'

const MAX_TEXT = 2_000_000
const MAX_IMAGES = 20
const MAX_IMAGE_DATA = 28_000_000
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/
const THINKING_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

type Handlers = {
  [Name in Exclude<keyof PincersApi, 'onEvents' | 'onTerminal'>]: (
    ...args: Parameters<PincersApi[Name]>
  ) => ReturnType<PincersApi[Name]>
}

/** A terminal's width or height in characters, as the renderer measured it. */
function size(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 1000) throw new Error('Unusable terminal size')
  return value
}

export class Controller {
  private hub = new SessionHub({ launch, env: piEnv, emit: (session, events) => this.emit(session, events) })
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
  /** Files exported since the start: the ones the window may have shown in their folder. */
  private exported = new Set<string>()
  /** Saved sessions on their way to being opened, by file. */
  private opening = new Map<string, Promise<OpenResult>>()
  /** Answers to the trust question given while Pincers is running, by folder. */
  private answered = new Map<string, string[]>()
  private queue: SessionBatch[] = []
  private flushing: NodeJS.Timeout | null = null
  private asking = false

  constructor(
    private window: BrowserWindow,
    private store: Store,
  ) {}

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
      settings: async () => this.settings(),
      chooseExportDir: () => this.chooseExportDir(),
      resetExportDir: async () => {
        this.store.exportDir = undefined
        return this.settings()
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
    await Promise.all([this.hub.closeAll(), this.terminals.closeAll()])
  }

  private async startup(): Promise<StartupInfo> {
    // A reloaded window starts from nothing, so the old sessions go.
    await this.close()
    const recents = this.store.recents
    for (const dir of recents) this.allowed.add(pathKey(dir))
    // Reading the sessions can take long after a restart of the computer; the last list is shown meanwhile.
    const cached = cachedSessions(this.sessionCache())
    this.remember(cached)
    return { recents, piVersion: piVersion(), saved: cached.sessions }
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
    this.queue = this.queue.filter((batch) => !closed.includes(batch.session))
    await rm(session.file, { force: true })
    this.deleted.add(session.file)
    this.listed.delete(session.file)
    return closed
  }

  private settings(): Settings {
    const chosen = this.store.exportDir
    return { exportDir: chosen ?? join(app.getPath('downloads'), 'Pincers-exports'), exportDirIsDefault: !chosen }
  }

  private async chooseExportDir(): Promise<Settings> {
    const result = await dialog.showOpenDialog(this.window, {
      title: 'Choose the export folder',
      defaultPath: this.settings().exportDir,
      properties: ['openDirectory', 'createDirectory'],
    })
    const dir = result.filePaths[0]
    if (!result.canceled && dir) {
      // Markdown files in pi's prompt or skill folders would change what pi does.
      if (isWithin(agentDir(piEnv()), dir)) throw new Error('Pincers does not write into pi’s own folder. Choose another one.')
      this.store.exportDir = dir
    }
    return this.settings()
  }

  private async exportSession(file: string): Promise<ExportResult> {
    const session = typeof file === 'string' ? this.listed.get(file) : undefined
    if (!session) throw new Error('Unknown session')
    try {
      const said = await readSaid({ node: launch().node, ...sessionHelper('read-session'), env: piEnv(), file: session.file })
      const name = exportName(session.title, session.modified)
      const path = await writeNew(this.settings().exportDir, name, markdownOf(session.title, said))
      this.exported.add(path)
      return { ok: true, path }
    } catch (error) {
      return { ok: false, error: `Could not export: ${(error as Error).message}` }
    }
  }

  private async openSaved(file: string): Promise<OpenResult> {
    const session = typeof file === 'string' ? this.listed.get(file) : undefined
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
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, error: `Folder not found: ${dir}` }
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

/** Answers the renderer's requests and owns the one open session. */
import { existsSync, statSync } from 'node:fs'
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, shell } from 'electron'
import type {
  DialogAnswer,
  ImageAttachment,
  OpenResult,
  PixieApi,
  SendMode,
  SessionEvent,
  StartupInfo,
} from '../shared/protocol.ts'
import { checkNode, launch, piVersion } from './launch.ts'
import { piEnv } from './pi/env.ts'
import { PiSession } from './pi/session.ts'
import { needsTrustQuestion, pathKey } from './pi/trust.ts'
import type { Store } from './store.ts'

const MAX_TEXT = 2_000_000
const MAX_IMAGES = 20
const MAX_IMAGE_DATA = 28_000_000
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/

type Handlers = {
  [Name in Exclude<keyof PixieApi, 'onEvents'>]: (
    ...args: Parameters<PixieApi[Name]>
  ) => ReturnType<PixieApi[Name]>
}

export class Controller {
  private session: PiSession | null = null
  private dir: string | null = null
  private trustArgs: string[] = []
  /** Folders the user picked or opened before; the renderer cannot start pi anywhere else. */
  private allowed = new Set<string>()
  private queue: SessionEvent[] = []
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
      send: (text, images, mode) => this.send(text, images, mode),
      stop: async () => (await this.session?.stop()) ?? [],
      clearQueue: async () => (await this.session?.clearQueue()) ?? [],
      newSession: () => this.newSession(),
      restart: () => this.restart(),
      answerDialog: async (id, answer: DialogAnswer) => this.session?.answerDialog(id, answer),
      commands: async () => (await this.session?.commands()) ?? [],
      openExternal: (url) => this.openExternal(url),
    }
    for (const [name, handler] of Object.entries(handlers)) {
      ipcMain.handle(`pixie:${name}`, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
        if (event.senderFrame !== this.window.webContents.mainFrame) throw new Error('Unknown sender')
        return (handler as (...values: unknown[]) => unknown)(...args)
      })
    }
  }

  get busy(): boolean {
    return this.session?.busy ?? false
  }

  /** Asks before cutting a run short. False means it should go on. */
  async mayInterrupt(question: string, goAhead: string): Promise<boolean> {
    if (!this.busy) return true
    if (this.asking) return false
    this.asking = true
    try {
      const { response } = await dialog.showMessageBox(this.window, {
        type: 'warning',
        title: 'pixie',
        message: question,
        detail: 'pi is still working. Going ahead stops the current run.',
        buttons: [goAhead, 'Keep working'],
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
    const session = this.session
    this.session = null
    await session?.close()
  }

  private async startup(): Promise<StartupInfo> {
    // A reloaded window starts from nothing, so the old session goes.
    await this.close()
    const recents = this.store.recents
    for (const dir of recents) this.allowed.add(pathKey(dir))
    return { recents, piVersion: piVersion() }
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
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, error: `Folder not found: ${dir}` }
    const trustArgs = await this.askTrust(dir)
    if (!trustArgs) return { ok: false, error: null }
    // Asked last: a run may well finish while the person is still picking a folder.
    if (!(await this.mayInterrupt('Switch folders?', 'Stop and switch'))) return { ok: false, error: null }
    return this.start(dir, trustArgs)
  }

  private async newSession(): Promise<void> {
    if (await this.mayInterrupt('Start a new session?', 'Stop and start new')) await this.session?.newSession()
  }

  private async restart(): Promise<void> {
    if (!this.dir) return
    const file = this.session?.sessionFile
    // pi names the file before writing it; a session that never got an answer has nothing to resume.
    await this.start(this.dir, this.trustArgs, file && existsSync(file) ? file : undefined)
  }

  private async start(dir: string, trustArgs: string[], resume?: string): Promise<OpenResult> {
    const runtime = launch()
    try {
      await checkNode(runtime.node)
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
    await this.close()
    this.dir = dir
    this.trustArgs = trustArgs
    this.emit([
      { type: 'clear', scope: 'all' },
      { type: 'project', dir },
    ])
    const session: PiSession = new PiSession({
      launch: runtime,
      cwd: dir,
      args: resume ? [...trustArgs, '--session', resume] : trustArgs,
      env: piEnv(),
      emit: (events) => {
        if (this.session === session) this.emit(events)
      },
    })
    this.session = session
    this.store.addRecent(dir)
    try {
      await session.start()
      if (resume) await session.loadHistory()
    } catch {
      // pi exited; the exit event carries its error output and the UI offers a restart.
    }
    return { ok: true, dir }
  }

  /** The flags to start pi with, or null when the user backs out. */
  private async askTrust(dir: string): Promise<string[] | null> {
    if (!needsTrustQuestion(dir)) return []
    let trusted = this.store.trustFor(dir)
    if (trusted === null) {
      const answer = await dialog.showMessageBox(this.window, {
        type: 'question',
        title: 'pixie',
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
    return [trusted ? '--approve' : '--no-approve']
  }

  private async send(text: string, images: ImageAttachment[], mode: SendMode): Promise<void> {
    const valid =
      typeof text === 'string' &&
      text.length <= MAX_TEXT &&
      (mode === 'steer' || mode === 'followUp') &&
      Array.isArray(images) &&
      images.length <= MAX_IMAGES &&
      images.every((image) => IMAGE_TYPE.test(image.mimeType) && image.data.length <= MAX_IMAGE_DATA)
    if (!valid) throw new Error('This message cannot be sent')
    if (!this.session) throw new Error('No session is open')
    await this.session.send(
      text,
      images.map(({ data, mimeType }) => ({ data, mimeType })),
      mode,
    )
  }

  private async openExternal(url: string): Promise<void> {
    const parsed = URL.canParse(url) ? new URL(url) : null
    if (parsed?.protocol === 'http:' || parsed?.protocol === 'https:') await shell.openExternal(parsed.href)
  }

  private emit(events: SessionEvent[]): void {
    this.queue.push(...events)
    // Streaming sends many small records; one message per frame keeps the UI smooth.
    this.flushing ??= setTimeout(() => {
      this.flushing = null
      const batch = this.queue.splice(0)
      if (!this.window.isDestroyed()) this.window.webContents.send('pixie:events', batch)
    }, 16)
  }
}

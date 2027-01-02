/** Pincers' own data, in its own folder (%APPDATA%\pincers on Windows). Never anything of pi's. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ModelRef } from '../shared/protocol.ts'
import { DEFAULT_LOOK, type Look, withLook } from '../shared/settings.ts'
import { pathKey } from './pi/trust.ts'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

interface Data {
  recents: string[]
  /** Answers to Pincers' own trust question, by folder. */
  trust: Record<string, boolean>
  bounds?: Bounds
  /** Where Export writes, once the person chose a folder. */
  exportDir?: string
  look: Look
  /** The model that names new sessions, when it is not the session's own. */
  titleModel?: ModelRef
}

const MAX_RECENTS = 8

export class Store {
  private data: Data

  constructor(private file: string) {
    this.data = { recents: [], trust: {}, look: DEFAULT_LOOK }
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<Data>
      if (Array.isArray(saved.recents)) this.data.recents = saved.recents.filter((dir) => typeof dir === 'string')
      if (saved.trust && typeof saved.trust === 'object') this.data.trust = saved.trust
      if (saved.bounds) this.data.bounds = saved.bounds
      if (typeof saved.exportDir === 'string' && saved.exportDir) this.data.exportDir = saved.exportDir
      this.data.look = withLook(DEFAULT_LOOK, saved.look)
      const { provider, id } = saved.titleModel ?? {}
      if (typeof provider === 'string' && typeof id === 'string') this.data.titleModel = { provider, id }
    } catch {
      // First start, or an unreadable file: begin empty.
    }
  }

  get recents(): string[] {
    return [...this.data.recents]
  }

  addRecent(dir: string): void {
    const others = this.data.recents.filter((other) => pathKey(other) !== pathKey(dir))
    this.data.recents = [dir, ...others].slice(0, MAX_RECENTS)
    this.save()
  }

  trustFor(dir: string): boolean | null {
    return this.data.trust[pathKey(dir)] ?? null
  }

  setTrust(dir: string, trusted: boolean): void {
    this.data.trust[pathKey(dir)] = trusted
    this.save()
  }

  get exportDir(): string | undefined {
    return this.data.exportDir
  }

  set exportDir(dir: string) {
    this.data.exportDir = dir
    this.save()
  }

  get look(): Look {
    return this.data.look
  }

  set look(look: Look) {
    this.data.look = look
    this.save()
  }

  get titleModel(): ModelRef | undefined {
    return this.data.titleModel
  }

  set titleModel(model: ModelRef | undefined) {
    this.data.titleModel = model
    this.save()
  }

  get bounds(): Bounds | undefined {
    return this.data.bounds
  }

  set bounds(bounds: Bounds) {
    this.data.bounds = bounds
    this.save()
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 2))
    renameSync(`${this.file}.tmp`, this.file)
  }
}

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PixieApi, SessionBatch, TerminalEvent } from '../shared/protocol.ts'

const call = (name: Exclude<keyof PixieApi, 'onEvents' | 'onTerminal'>) => (...args: unknown[]) =>
  ipcRenderer.invoke(`pixie:${name}`, ...args) as Promise<never>

const listen =
  <T>(channel: string) =>
  (listener: (value: T) => void) => {
    const handler = (_event: IpcRendererEvent, value: T) => listener(value)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  }

const api: PixieApi = {
  startup: call('startup'),
  pickFolder: call('pickFolder'),
  openProject: call('openProject'),
  listSessions: call('listSessions'),
  openSaved: call('openSaved'),
  activate: call('activate'),
  send: call('send'),
  stop: call('stop'),
  clearQueue: call('clearQueue'),
  restart: call('restart'),
  answerDialog: call('answerDialog'),
  commands: call('commands'),
  models: call('models'),
  setModel: call('setModel'),
  setThinkingLevel: call('setThinkingLevel'),
  openTerminal: call('openTerminal'),
  writeTerminal: call('writeTerminal'),
  resizeTerminal: call('resizeTerminal'),
  changes: call('changes'),
  openExternal: call('openExternal'),
  onEvents: listen<SessionBatch[]>('pixie:events'),
  onTerminal: listen<TerminalEvent>('pixie:terminal'),
}

contextBridge.exposeInMainWorld('pixie', api)

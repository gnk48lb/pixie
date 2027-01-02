import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PincersApi, SessionBatch, Settings, ShowRequest, TerminalEvent } from '../shared/protocol.ts'

const call = (name: Exclude<keyof PincersApi, 'onEvents' | 'onTerminal' | 'onShow' | 'onSettings'>) => (...args: unknown[]) =>
  ipcRenderer.invoke(`pincers:${name}`, ...args) as Promise<never>

const listen =
  <T>(channel: string) =>
  (listener: (value: T) => void) => {
    const handler = (_event: IpcRendererEvent, value: T) => listener(value)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  }

const api: PincersApi = {
  startup: call('startup'),
  pickFolder: call('pickFolder'),
  openProject: call('openProject'),
  listSessions: call('listSessions'),
  deleteSession: call('deleteSession'),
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
  changeSettings: call('changeSettings'),
  chooseExportDir: call('chooseExportDir'),
  openExportDir: call('openExportDir'),
  titleModels: call('titleModels'),
  exportSession: call('exportSession'),
  showExport: call('showExport'),
  onEvents: listen<SessionBatch[]>('pincers:events'),
  onTerminal: listen<TerminalEvent>('pincers:terminal'),
  onShow: listen<ShowRequest>('pincers:show'),
  onSettings: listen<Settings>('pincers:settings'),
}

contextBridge.exposeInMainWorld('pincers', api)

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PixieApi, SessionBatch } from '../shared/protocol.ts'

const call = (name: Exclude<keyof PixieApi, 'onEvents'>) => (...args: unknown[]) =>
  ipcRenderer.invoke(`pixie:${name}`, ...args) as Promise<never>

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
  openExternal: call('openExternal'),
  onEvents(listener) {
    const handler = (_event: IpcRendererEvent, batches: SessionBatch[]) => listener(batches)
    ipcRenderer.on('pixie:events', handler)
    return () => ipcRenderer.removeListener('pixie:events', handler)
  },
}

contextBridge.exposeInMainWorld('pixie', api)

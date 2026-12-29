import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PincersApi, SessionBatch } from '../shared/protocol.ts'

const call = (name: Exclude<keyof PincersApi, 'onEvents'>) => (...args: unknown[]) =>
  ipcRenderer.invoke(`pincers:${name}`, ...args) as Promise<never>

const api: PincersApi = {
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
    ipcRenderer.on('pincers:events', handler)
    return () => ipcRenderer.removeListener('pincers:events', handler)
  },
}

contextBridge.exposeInMainWorld('pincers', api)

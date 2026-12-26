import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PixieApi, SessionEvent } from '../shared/protocol.ts'

const call = (name: Exclude<keyof PixieApi, 'onEvents'>) => (...args: unknown[]) =>
  ipcRenderer.invoke(`pixie:${name}`, ...args) as Promise<never>

const api: PixieApi = {
  startup: call('startup'),
  pickFolder: call('pickFolder'),
  openProject: call('openProject'),
  send: call('send'),
  stop: call('stop'),
  clearQueue: call('clearQueue'),
  newSession: call('newSession'),
  restart: call('restart'),
  answerDialog: call('answerDialog'),
  commands: call('commands'),
  openExternal: call('openExternal'),
  onEvents(listener) {
    const handler = (_event: IpcRendererEvent, events: SessionEvent[]) => listener(events)
    ipcRenderer.on('pixie:events', handler)
    return () => ipcRenderer.removeListener('pixie:events', handler)
  },
}

contextBridge.exposeInMainWorld('pixie', api)

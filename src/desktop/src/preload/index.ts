import { contextBridge, ipcRenderer } from 'electron'
import type { EngineStatus } from '../shared/engineStatus'

const api = {
  engine: {
    status: (): Promise<EngineStatus> => ipcRenderer.invoke('engine:status'),
    /** Calls back on every change. Returns a function that stops it. */
    onStatus: (callback: (status: EngineStatus) => void): (() => void) => {
      const listener = (_event: unknown, status: EngineStatus): void => callback(status)
      ipcRenderer.on('engine:status', listener)
      return () => ipcRenderer.off('engine:status', listener)
    }
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)

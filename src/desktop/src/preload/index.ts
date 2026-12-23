import { contextBridge, ipcRenderer } from 'electron'
import { freeMemoryOf } from '../shared/freeMemory'
import type { EngineStatus } from '../shared/engineStatus'
import type {
  HostKeyAnswer,
  OutputBatch,
  Result,
  SessionChange,
  TerminalSize
} from '../shared/session'

const api = {
  engine: {
    status: (): Promise<EngineStatus> => ipcRenderer.invoke('engine:status'),
    /** Calls back on every change. Returns a function that stops it. */
    onStatus: (callback: (status: EngineStatus) => void): (() => void) => {
      const listener = (_event: unknown, status: EngineStatus): void => callback(status)
      ipcRenderer.on('engine:status', listener)
      return () => ipcRenderer.off('engine:status', listener)
    }
  },
  sessions: {
    /** Starts to connect, and returns the session's id. onChange tells how it goes. */
    open: (address: string, size: TerminalSize): Promise<Result<string>> =>
      ipcRenderer.invoke('session:open', address, size),
    answerHostKey: (sessionId: string, answer: HostKeyAnswer): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerHostKey', sessionId, answer),
    answerPassword: (sessionId: string, password: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerPassword', sessionId, password),
    /** The answers are in the order of the questions. */
    answerQuestions: (sessionId: string, answers: string[]): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerQuestions', sessionId, answers),
    write: (sessionId: string, data: Uint8Array): Promise<Result<void>> =>
      ipcRenderer.invoke('session:write', sessionId, data),
    resize: (sessionId: string, size: TerminalSize): Promise<Result<void>> =>
      ipcRenderer.invoke('session:resize', sessionId, size),
    /** Waits for the next output. Ask again once it is on screen, so that the host cannot run ahead. */
    readOutput: (sessionId: string): Promise<Result<OutputBatch>> => {
      const reading: Promise<Result<OutputBatch>> = ipcRenderer.invoke(
        'session:readOutput',
        sessionId
      )
      void reading.then((batch) => {
        // The page gets a copy, a moment from now.
        if (batch.ok) setTimeout(() => freeMemoryOf(batch.value.data))
      })
      return reading
    },
    close: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:close', sessionId),
    /** Calls back on every change of every session. Returns a function that stops it. */
    onChange: (callback: (change: SessionChange) => void): (() => void) => {
      const listener = (_event: unknown, change: SessionChange): void => callback(change)
      ipcRenderer.on('session:change', listener)
      return () => ipcRenderer.off('session:change', listener)
    }
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)

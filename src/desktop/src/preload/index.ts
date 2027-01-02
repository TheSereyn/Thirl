import { contextBridge, ipcRenderer } from 'electron'
import { freeMemoryOf } from '../shared/freeMemory'
import type { EngineStatus } from '../shared/engineStatus'
import type { HostDetails, HostList, StoredHosts } from '../shared/hosts'
import type { Result } from '../shared/result'
import type {
  AgentKeys,
  ControlLine,
  Destination,
  HostKeyAnswer,
  OutputBatch,
  PasteChange,
  SessionChange,
  TerminalSize
} from '../shared/session'
import type { Settings, StoredSettings } from '../shared/settings'
import type { NewPassword, SavedPassword, VaultState } from '../shared/vault'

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
    open: (destination: Destination, size: TerminalSize): Promise<Result<string>> =>
      ipcRenderer.invoke('session:open', destination, size),
    answerHostKey: (sessionId: string, answer: HostKeyAnswer): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerHostKey', sessionId, answer),
    /** To save it, the session has to be connected first. It then says that the password can be saved. */
    answerPassword: (sessionId: string, password: string, save: boolean): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerPassword', sessionId, password, save),
    /** Opens the key file of the session. */
    answerPassphrase: (sessionId: string, passphrase: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerPassphrase', sessionId, passphrase),
    /**
     * Saves that password for a saved host, and returns the new list. The vault has to be open.
     *
     * @param forAll Puts it in the place of the one that the host refused, for all hosts that use that.
     */
    saveTypedPassword: (
      sessionId: string,
      hostId: string,
      forAll: boolean
    ): Promise<Result<HostList>> =>
      ipcRenderer.invoke('session:saveTypedPassword', sessionId, hostId, forAll),
    /** The user does not want to save it any more. */
    forgetTypedPassword: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:forgetTypedPassword', sessionId),
    /** The user types the password of the host, instead of unlocking or sending the saved one. */
    skipSavedPassword: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:skipSavedPassword', sessionId),
    /** Sends the saved password to the host, now and later, because the user agreed. */
    useSavedPassword: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:useSavedPassword', sessionId),
    /** The answers are in the order of the questions. A password that is the only one can be saved, likewise. */
    answerQuestions: (sessionId: string, answers: string[], save: boolean): Promise<Result<void>> =>
      ipcRenderer.invoke('session:answerQuestions', sessionId, answers, save),
    write: (sessionId: string, data: Uint8Array): Promise<Result<void>> =>
      ipcRenderer.invoke('session:write', sessionId, data),
    /** Sends pasted text to a serial port, line by line. onPaste tells how it goes. */
    paste: (sessionId: string, data: Uint8Array): Promise<Result<void>> =>
      ipcRenderer.invoke('session:paste', sessionId, data),
    /** Sends nothing more of what was pasted. */
    stopPaste: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:stopPaste', sessionId),
    /** Changes the wait after each pasted line, also for a paste that is under way. */
    setPasteWait: (sessionId: string, milliseconds: number): Promise<Result<void>> =>
      ipcRenderer.invoke('session:setPasteWait', sessionId, milliseconds),
    /** Calls back while a paste takes long, and once it is over. Returns a function that stops it. */
    onPaste: (callback: (change: PasteChange) => void): (() => void) => {
      const listener = (_event: unknown, change: PasteChange): void => callback(change)
      ipcRenderer.on('session:paste', listener)
      return () => ipcRenderer.off('session:paste', listener)
    },
    /** Interrupts a device, over a session that can do that. */
    sendBreak: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:sendBreak', sessionId),
    /** Switches a line of a serial port, over a session that has it. */
    setControlLine: (sessionId: string, line: ControlLine, isOn: boolean): Promise<Result<void>> =>
      ipcRenderer.invoke('session:setControlLine', sessionId, line, isOn),
    resize: (sessionId: string, size: TerminalSize): Promise<Result<void>> =>
      ipcRenderer.invoke('session:resize', sessionId, size),
    /**
     * Waits for the next output. Ask again once the terminal has started on the last, so that the host
     * cannot run ahead.
     */
    readOutput: async (sessionId: string): Promise<Result<OutputBatch>> => {
      const batch: Result<OutputBatch> = await ipcRenderer.invoke('session:readOutput', sessionId)
      // The page gets a copy as soon as this returns. A timer runs after that.
      if (batch.ok) setTimeout(() => freeMemoryOf(batch.value.data))
      return batch
    },
    /** Tries at once, for a session that waits to reconnect. */
    reconnectNow: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:reconnectNow', sessionId),
    /** Ends a session that dropped, instead of connecting again. */
    stopRetrying: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:stopRetrying', sessionId),
    close: (sessionId: string): Promise<Result<void>> =>
      ipcRenderer.invoke('session:close', sessionId),
    /** Calls back on every change of every session. Returns a function that stops it. */
    onChange: (callback: (change: SessionChange) => void): (() => void) => {
      const listener = (_event: unknown, change: SessionChange): void => callback(change)
      ipcRenderer.on('session:change', listener)
      return () => ipcRenderer.off('session:change', listener)
    }
  },
  serial: {
    /** The names of the ports that this computer has now. */
    listPorts: (): Promise<Result<string[]>> => ipcRenderer.invoke('serial:listPorts')
  },
  hosts: {
    read: (): Promise<Result<StoredHosts>> => ipcRenderer.invoke('hosts:read'),
    /** Saves a host. Returns the list with the new one, which is last. A new password goes into the vault, which has to be open. */
    add: (details: HostDetails, newPassword?: NewPassword): Promise<Result<HostList>> =>
      ipcRenderer.invoke('hosts:add', details, newPassword),
    /** Replaces every detail of a host. Returns the new list. The same goes for a new password. */
    change: (
      id: string,
      details: HostDetails,
      newPassword?: NewPassword
    ): Promise<Result<HostList>> => ipcRenderer.invoke('hosts:change', id, details, newPassword),
    /**
     * Lets the user choose a private key in a window of the system, and returns its path. Undefined when they chose
     * none. A host takes no other path, apart from those that saved hosts have already.
     */
    pickKeyFile: (): Promise<string | undefined> => ipcRenderer.invoke('hosts:pickKeyFile'),
    /**
     * The keys in the user's SSH agent. The first time, the user has to allow that in a window of the system. Until
     * then, no host can use the agent.
     */
    listAgentKeys: (): Promise<Result<AgentKeys>> => ipcRenderer.invoke('hosts:listAgentKeys'),
    /** Returns what is left. */
    delete: (id: string): Promise<Result<HostList>> => ipcRenderer.invoke('hosts:delete', id),
    /** Makes a folder, at the top or in another one. Returns the list with it. */
    addFolder: (name: string, parentId?: string): Promise<Result<HostList>> =>
      ipcRenderer.invoke('hosts:addFolder', name, parentId),
    /** Returns the new list. */
    renameFolder: (id: string, name: string): Promise<Result<HostList>> =>
      ipcRenderer.invoke('hosts:renameFolder', id, name),
    /** Puts a folder, with all that is in it, into another one, or at the top. Returns the new list. */
    moveFolder: (id: string, parentId?: string): Promise<Result<HostList>> =>
      ipcRenderer.invoke('hosts:moveFolder', id, parentId),
    /** Deletes a folder with all that is in it, unless that is not the number of hosts and folders that the user was told. Returns what is left. */
    deleteFolder: (id: string, hosts: number, folders: number): Promise<Result<HostList>> =>
      ipcRenderer.invoke('hosts:deleteFolder', id, hosts, folders)
  },
  vault: {
    /** Whether the saved passwords can be used. No call ever returns one of them. */
    read: (): Promise<Result<VaultState>> => ipcRenderer.invoke('vault:read'),
    /** The names of the saved passwords. Only an open vault has an answer. */
    listPasswords: (): Promise<Result<SavedPassword[]>> =>
      ipcRenderer.invoke('vault:listPasswords'),
    /** Makes a vault and opens it. Nobody can recover its master password. */
    create: (masterPassword: string): Promise<Result<void>> =>
      ipcRenderer.invoke('vault:create', masterPassword),
    /** Opens the vault until Thirl closes. */
    unlock: (masterPassword: string): Promise<Result<void>> =>
      ipcRenderer.invoke('vault:unlock', masterPassword),
    /** Puts another master password in the place of the current one, and opens the vault. Older copies of the file keep the old one. */
    changeMasterPassword: (current: string, wanted: string): Promise<Result<void>> =>
      ipcRenderer.invoke('vault:changeMasterPassword', current, wanted),
    /** Gives a saved password another name, which no other one may have. */
    renamePassword: (id: string, name: string): Promise<Result<void>> =>
      ipcRenderer.invoke('vault:renamePassword', id, name),
    /** Puts another password in the place of a saved one, for all hosts that use it. */
    replacePassword: (id: string, password: string): Promise<Result<void>> =>
      ipcRenderer.invoke('vault:replacePassword', id, password),
    /** Deletes a saved password, unless that is not the number of hosts that the user was told use it. Returns the hosts, which do not use it any more. */
    deletePassword: (id: string, hosts?: number): Promise<Result<HostList>> =>
      ipcRenderer.invoke('vault:deletePassword', id, hosts),
    /** Calls back when read() or listPasswords() can have another answer. Returns a function that stops it. */
    onChange: (callback: () => void): (() => void) => {
      const listener = (): void => callback()
      ipcRenderer.on('vault:change', listener)
      return () => ipcRenderer.off('vault:change', listener)
    }
  },
  settings: {
    read: (): Promise<Result<StoredSettings>> => ipcRenderer.invoke('settings:read'),
    /** Saves these settings, and leaves the others as they are. */
    change: (changes: Partial<Settings>): Promise<Result<void>> =>
      ipcRenderer.invoke('settings:change', changes)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)

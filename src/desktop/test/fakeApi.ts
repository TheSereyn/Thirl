import type { Api } from '../src/preload/index'
import type { EngineStatus } from '../src/shared/engineStatus'
import type { Folder, HostDetails, HostList, SavedHost } from '../src/shared/hosts'
import type { Result } from '../src/shared/result'
import type {
  AgentKeys,
  OutputBatch,
  PasteChange,
  PasteProgress,
  SessionChange,
  SessionStatus
} from '../src/shared/session'
import type { StoredSettings } from '../src/shared/settings'
import type { NewPassword, SavedPassword, VaultState } from '../src/shared/vault'

/** What a test can do to the fake preload API, from inside the page. */
export interface Fake {
  /** The answer to engine.status(). */
  status: EngineStatus
  /** Tells the page that the engine's status changed. */
  changeStatus: (status: EngineStatus) => void
  /** Makes sessions.open() and sessions.setControlLine() refuse with this code. Otherwise each session gets an id: session-1, session-2 and so on. */
  refusal: number | undefined
  /** The saved hosts. A new one gets the id host-1, host-2 and so on. */
  hosts: SavedHost[]
  /** Their folders. A new one gets the id folder-1, folder-2 and so on. */
  folders: Folder[]
  /** Whether the file with them is damaged. */
  areHostsDamaged: boolean
  /** The ids of the hosts whose password the engine has just taken out of the file. */
  passwordsRemovedFrom: string[]
  /** Whether that failed. */
  arePasswordsStillInFile: boolean
  /** Makes every call about saved hosts fail with this code. */
  hostRefusal: number | undefined
  /** What the user chooses in the window for a key file. Undefined for nothing, and null when it cannot open. */
  keyFile: string | undefined | null
  /** The answer to hosts.listAgentKeys(). Without it, the user does not allow that. */
  agent: AgentKeys | undefined
  /** The answer to vault.read(). Creating or unlocking it opens it. */
  vault: VaultState
  /** What is in it. A password that is saved with a host gets the id password-1, password-2 and so on. */
  passwords: SavedPassword[]
  /** Makes every change to the vault fail with this code. */
  vaultRefusal: number | undefined
  /** The answer to settings.read(). */
  stored: StoredSettings
  /** The answer to settings.read() waits for this. */
  beforeRead: Promise<void>
  /** The answer to serial.listPorts(). Without it, the call fails. */
  ports: string[] | undefined
  /** Whether settings.change() can write the file. */
  canSave: boolean
  /** The answer to sessions.open() waits for this. */
  beforeOpened: Promise<void>
  /** Tells the page that a session has changed. Without an id, it is the one that the page opened last. */
  changeSession: (status: SessionStatus, id?: string) => void
  /** Tells the page how far a paste is, or that it is over. */
  changePaste: (progress?: PasteProgress, id?: string) => void
  /** Lets a host print, as text or as bytes. */
  print: (output: string | number[], id?: string) => void
  /** Ends the output of a session, as when the shell has gone. */
  endOutput: (id?: string) => void
  /** How many batches of a session's output the page has not asked for yet. */
  unread: (id: string) => number
  /** Every call about sessions, hosts and settings, in order, with what the page sent. Bytes become text. */
  calls: unknown[][]
}

declare global {
  interface Window {
    fake: Fake
  }
}

/** Runs in the page before the interface does, so it can use nothing from outside itself. */
export function installFakeApi(): void {
  const statusListeners = new Set<(status: EngineStatus) => void>()
  const changeListeners = new Set<(change: SessionChange) => void>()
  const pasteListeners = new Set<(change: PasteChange) => void>()
  const vaultListeners = new Set<() => void>()
  const outputs = new Map<string, { batches: OutputBatch[]; wakeReader: () => void }>()
  let opened = 0
  const last = (): string => `session-${opened}`

  const outputOf = (id: string): { batches: OutputBatch[]; wakeReader: () => void } => {
    const output = outputs.get(id) ?? { batches: [], wakeReader: () => {} }
    outputs.set(id, output)
    return output
  }
  const push = (id: string, batch: OutputBatch): void => {
    outputOf(id).batches.push(batch)
    outputOf(id).wakeReader()
  }

  const fake: Fake = {
    status: { state: 'running', version: '1.0' },
    changeStatus: (status) => {
      fake.status = status
      statusListeners.forEach((listener) => listener(status))
    },
    refusal: undefined,
    hosts: [],
    folders: [],
    areHostsDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false,
    hostRefusal: undefined,
    keyFile: undefined,
    agent: undefined,
    vault: 'none',
    passwords: [],
    vaultRefusal: undefined,
    stored: {
      settings: {
        screenReaderMode: false,
        keepPasswords: true,
        terminalScheme: 'thirl',
        terminalFont: '',
        terminalFontSize: 14,
        terminalLineHeight: 1.2
      },
      isUnreadable: false
    },
    beforeRead: Promise.resolve(),
    ports: [],
    canSave: true,
    beforeOpened: Promise.resolve(),
    changeSession: (status, sessionId = last()) => {
      changeListeners.forEach((listener) => listener({ sessionId, status }))
    },
    changePaste: (progress, sessionId = last()) => {
      pasteListeners.forEach((listener) => listener({ sessionId, progress }))
    },
    print: (text, id = last()) => {
      const data = typeof text === 'string' ? new TextEncoder().encode(text) : new Uint8Array(text)
      push(id, { data, completed: false })
    },
    endOutput: (id = last()) => push(id, { data: new Uint8Array(), completed: true }),
    unread: (id) => outputOf(id).batches.length,
    calls: []
  }

  const record = async (...call: unknown[]): Promise<Result<void>> => {
    fake.calls.push(call)
    return { ok: true, value: undefined }
  }

  /** @param id What the change is about. The change fails when it is not there. */
  const changeHosts = (change: (list: HostList) => HostList, id?: string): Result<HostList> => {
    if (fake.hostRefusal !== undefined) return { ok: false, code: fake.hostRefusal }
    const { hosts, folders } = fake
    if (id !== undefined && ![...hosts, ...folders].some((it) => it.id === id)) {
      return { ok: false, code: 1012 }
    }
    Object.assign(fake, change({ hosts, folders }))
    return { ok: true, value: { hosts: fake.hosts, folders: fake.folders } }
  }
  const isInside = (folder: string | undefined, id: string): boolean => {
    if (folder === undefined || folder === id) return folder === id
    return isInside(fake.folders.find((it) => it.id === folder)?.parentId, id)
  }
  let added = 0
  const withPassword = (details: HostDetails, newPassword?: NewPassword): HostDetails => {
    if (!newPassword) return details
    const id = `password-${fake.passwords.length + 1}`
    const name = newPassword.name ?? details.address
    fake.passwords = [...fake.passwords, { id, name, wasRefused: false }]
    return { ...details, passwordId: id }
  }
  const changeVault = (change: () => void, ...call: unknown[]): Result<void> => {
    fake.calls.push(call)
    if (fake.vaultRefusal !== undefined) return { ok: false, code: fake.vaultRefusal }
    change()
    vaultListeners.forEach((listener) => listener())
    return { ok: true, value: undefined }
  }

  const openVault = (...call: unknown[]): Result<void> =>
    changeVault(
      () => {
        fake.vault = 'open'
      },
      ...call
    )

  const api: Api = {
    engine: {
      status: async () => fake.status,
      onStatus: (callback) => {
        statusListeners.add(callback)
        return () => statusListeners.delete(callback)
      }
    },
    sessions: {
      open: async (
        { kind, address, line, passwordId, keyFile, agent, allowsOlderAlgorithms },
        size
      ) => {
        const more = [line, passwordId, keyFile, agent, allowsOlderAlgorithms && 'older'].filter(
          Boolean
        )
        fake.calls.push(['open', address, size, kind, ...more])
        const id = fake.refusal === undefined ? `session-${++opened}` : ''
        await fake.beforeOpened
        return fake.refusal === undefined
          ? { ok: true, value: id }
          : { ok: false, code: fake.refusal }
      },
      answerHostKey: (id, answer) => record('answerHostKey', id, answer),
      answerPassword: (id, password, save) =>
        record('answerPassword', id, password, ...(save ? ['save'] : [])),
      answerPassphrase: (id, passphrase) => record('answerPassphrase', id, passphrase),
      skipSavedPassword: (id) => record('skipSavedPassword', id),
      useSavedPassword: (id) => record('useSavedPassword', id),
      answerQuestions: (id, answers, save) =>
        record('answerQuestions', id, answers, ...(save ? ['save'] : [])),
      saveTypedPassword: async (id, hostId, forAll) => {
        fake.calls.push(['saveTypedPassword', id, hostId, ...(forAll ? ['forAll'] : [])])
        if (fake.vault !== 'open') return { ok: false, code: fake.vault === 'none' ? 1019 : 1018 }
        return changeHosts(
          ({ hosts, folders }) => ({
            hosts: hosts.map((host) =>
              host.id === hostId && !forAll
                ? { ...withPassword(host, { text: '' }), id: hostId }
                : host
            ),
            folders
          }),
          hostId
        )
      },
      forgetTypedPassword: (id) => record('forgetTypedPassword', id),
      write: (id, data) => record('write', id, new TextDecoder().decode(data)),
      paste: (id, data) => record('paste', id, new TextDecoder().decode(data)),
      stopPaste: (id) => record('stopPaste', id),
      setPasteWait: (id, milliseconds) => record('setPasteWait', id, milliseconds),
      onPaste: (callback) => {
        pasteListeners.add(callback)
        return () => pasteListeners.delete(callback)
      },
      sendBreak: (id) => record('sendBreak', id),
      setControlLine: async (id, line, isOn) => {
        await record('setControlLine', id, line, isOn)
        return fake.refusal === undefined
          ? { ok: true, value: undefined }
          : { ok: false, code: fake.refusal }
      },
      resize: (id, size) => record('resize', id, size),
      readOutput: async (id) => {
        const output = outputOf(id)
        while (output.batches.length === 0) {
          await new Promise<void>((resolve) => (output.wakeReader = resolve))
        }
        return { ok: true, value: output.batches.shift()! }
      },
      reconnectNow: (id) => record('reconnectNow', id),
      stopRetrying: (id) => record('stopRetrying', id),
      close: (id) => record('close', id),
      onChange: (callback) => {
        changeListeners.add(callback)
        return () => changeListeners.delete(callback)
      }
    },
    serial: {
      listPorts: async () => {
        fake.calls.push(['listPorts'])
        return fake.ports ? { ok: true, value: fake.ports } : { ok: false, code: -1 }
      }
    },
    hosts: {
      read: async () =>
        fake.hostRefusal === undefined
          ? {
              ok: true,
              value: {
                hosts: fake.hosts,
                folders: fake.folders,
                isDamaged: fake.areHostsDamaged,
                passwordsRemovedFrom: fake.passwordsRemovedFrom,
                arePasswordsStillInFile: fake.arePasswordsStillInFile
              }
            }
          : { ok: false, code: fake.hostRefusal },
      add: async (details, newPassword) => {
        fake.calls.push(['addHost', details, ...Object.values(newPassword ?? {})])
        const { folderId } = details
        if (folderId !== undefined && !fake.folders.some(({ id }) => id === folderId)) {
          return { ok: false, code: 1012 }
        }
        return changeHosts(({ hosts, folders }) => ({
          hosts: [...hosts, { ...withPassword(details, newPassword), id: `host-${++added}` }],
          folders
        }))
      },
      change: async (id, details, newPassword) => {
        fake.calls.push(['changeHost', id, details, ...Object.values(newPassword ?? {})])
        const changed = withPassword(details, newPassword)
        return changeHosts(
          ({ hosts, folders }) => ({
            hosts: hosts.map((host) => (host.id === id ? { ...changed, id } : host)),
            folders
          }),
          id
        )
      },
      pickKeyFile: async () => {
        if (fake.keyFile === null) throw new Error('No window')
        return fake.keyFile
      },
      listAgentKeys: async () => {
        fake.calls.push(['listAgentKeys'])
        return fake.agent ? { ok: true, value: fake.agent } : { ok: false, code: -2 }
      },
      delete: async (id) => {
        fake.calls.push(['deleteHost', id])
        return changeHosts(
          ({ hosts, folders }) => ({ hosts: hosts.filter((host) => host.id !== id), folders }),
          id
        )
      },
      addFolder: async (name, parentId) => {
        fake.calls.push(['addFolder', name, parentId])
        return changeHosts(({ hosts, folders }) => ({
          hosts,
          folders: [...folders, { id: `folder-${++added}`, name, parentId }]
        }))
      },
      renameFolder: async (id, name) => {
        fake.calls.push(['renameFolder', id, name])
        return changeHosts(
          ({ hosts, folders }) => ({
            hosts,
            folders: folders.map((folder) => (folder.id === id ? { ...folder, name } : folder))
          }),
          id
        )
      },
      moveFolder: async (id, parentId) => {
        fake.calls.push(['moveFolder', id, parentId])
        if (parentId !== undefined && !fake.folders.some((folder) => folder.id === parentId)) {
          return { ok: false, code: 1012 }
        }
        return changeHosts(
          ({ hosts, folders }) => ({
            hosts,
            folders: folders.map((folder) => (folder.id === id ? { ...folder, parentId } : folder))
          }),
          id
        )
      },
      deleteFolder: async (id, hosts, folders) => {
        fake.calls.push(['deleteFolder', id, hosts, folders])
        const held = fake.hosts.filter(({ folderId }) => isInside(folderId, id)).length
        const inside = fake.folders.filter(({ parentId }) => isInside(parentId, id)).length
        if (held !== hosts || inside !== folders) return { ok: false, code: 1015 }
        return changeHosts(
          ({ hosts, folders }) => ({
            hosts: hosts.filter(({ folderId }) => !isInside(folderId, id)),
            folders: folders.filter((folder) => !isInside(folder.id, id))
          }),
          id
        )
      }
    },
    vault: {
      read: async () => ({ ok: true, value: fake.vault }),
      listPasswords: async () =>
        fake.vault === 'open' ? { ok: true, value: fake.passwords } : { ok: false, code: 1018 },
      create: async (masterPassword) => openVault('createVault', masterPassword),
      unlock: async (masterPassword) => openVault('unlockVault', masterPassword),
      changeMasterPassword: async (current, wanted) =>
        openVault('changeMasterPassword', current, wanted),
      renamePassword: async (id, name) =>
        changeVault(
          () => {
            fake.passwords = fake.passwords.map((it) => (it.id === id ? { ...it, name } : it))
          },
          'renamePassword',
          id,
          name
        ),
      replacePassword: async (id, password) =>
        changeVault(
          () => {
            fake.passwords = fake.passwords.map((it) =>
              it.id === id ? { ...it, wasRefused: false } : it
            )
          },
          'replacePassword',
          id,
          password
        ),
      deletePassword: async (id, hosts) => {
        const users = fake.hosts.filter(({ passwordId }) => passwordId === id).length
        if (hosts !== undefined && hosts !== users) return { ok: false, code: 1032 }
        const result = changeVault(
          () => {
            fake.passwords = fake.passwords.filter((it) => it.id !== id)
          },
          'deletePassword',
          id,
          hosts
        )
        if (!result.ok) return result
        return changeHosts(({ hosts, folders }) => ({
          hosts: hosts.map((host) =>
            host.passwordId === id ? { ...host, passwordId: undefined } : host
          ),
          folders
        }))
      },
      onChange: (callback) => {
        vaultListeners.add(callback)
        return () => vaultListeners.delete(callback)
      }
    },
    settings: {
      read: async () => {
        const { stored } = fake
        await fake.beforeRead
        return { ok: true, value: stored }
      },
      change: async (changes) => {
        fake.calls.push(['change', changes])
        return fake.canSave ? { ok: true, value: undefined } : { ok: false, code: 1008 }
      }
    }
  }

  window.fake = fake
  window.api = api
}

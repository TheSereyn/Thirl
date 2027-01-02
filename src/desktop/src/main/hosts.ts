import type { MessageConnection } from 'vscode-jsonrpc/node'
import {
  longestFolderName,
  longestHostName,
  longestNotes,
  type HostDetails,
  type HostList,
  type StoredHosts
} from '../shared/hosts'
import type { Result } from '../shared/result'
import { longestPassword, longestPasswordName } from '../shared/vault'
import { callsTo, checkCount, checkId, checkText, invalid, type Call } from './calls'
import type { KeyFiles } from './keyFiles'
import { parseHostList, parseStoredHosts } from './messages'
import { checkDestination } from './sessions'

/** The calls about saved hosts that the page can make. The engine keeps the hosts. */
export class HostCalls {
  readonly #call: Call
  readonly #keyFiles: KeyFiles

  constructor(connection: () => MessageConnection, keyFiles: KeyFiles) {
    this.#call = callsTo(connection)
    this.#keyFiles = keyFiles
  }

  read(): Promise<Result<StoredHosts>> {
    return this.#call('hosts/read', undefined, (answer) =>
      this.#keyFiles.learn(parseStoredHosts(answer))
    )
  }

  /** Returns the list with the new one. A new password goes into the vault. */
  add(details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    const host = { ...checkDetails(details, this.#keyFiles), ...checkNewPassword(newPassword) }
    return this.#change('hosts/add', host)
  }

  /** Replaces every detail of a host. Returns the new list. A new password goes into the vault. */
  change(id: unknown, details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    const host = {
      id: checkId(id),
      ...checkDetails(details, this.#keyFiles),
      ...checkNewPassword(newPassword)
    }
    return this.#change('hosts/change', host)
  }

  /** Returns what is left. */
  delete(id: unknown): Promise<Result<HostList>> {
    return this.#change('hosts/delete', { id: checkId(id) })
  }

  /** Makes a folder, at the top or in another one. Returns the list with it. */
  addFolder(name: unknown, parentId?: unknown): Promise<Result<HostList>> {
    const folder = { name: checkText(name, longestFolderName), ...inFolder('parentId', parentId) }
    return this.#change('hosts/addFolder', folder)
  }

  /** Returns the new list. */
  renameFolder(id: unknown, name: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), name: checkText(name, longestFolderName) }
    return this.#change('hosts/renameFolder', folder)
  }

  /** Puts a folder, with all that is in it, into another one, or at the top. Returns the new list. */
  moveFolder(id: unknown, parentId?: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), ...inFolder('parentId', parentId) }
    return this.#change('hosts/moveFolder', folder)
  }

  /**
   * Deletes a folder with all that is in it, unless that is not what the user was told. Returns what is left.
   *
   * @param hosts How many hosts the user was told that it holds, also further inside.
   * @param folders The same for folders.
   */
  deleteFolder(id: unknown, hosts: unknown, folders: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), hosts: checkCount(hosts), folders: checkCount(folders) }
    return this.#change('hosts/deleteFolder', folder)
  }

  /** Lets the user choose the private key to sign in to a host with. Undefined when they chose none. */
  pickKeyFile(): Promise<string | undefined> {
    return this.#keyFiles.pick()
  }

  /** Every change is answered with the new list. */
  #change(method: string, request: object): Promise<Result<HostList>> {
    return this.#call(method, request, (answer) => this.#keyFiles.learn(parseHostList(answer)))
  }
}

function checkDetails(value: unknown, keyFiles: KeyFiles): HostDetails {
  const destination = checkDestination(value, keyFiles)
  if (typeof value !== 'object' || value === null || !('name' in value) || !('notes' in value)) {
    throw invalid()
  }
  return {
    ...destination,
    name: checkText(value.name, longestHostName),
    notes: checkText(value.notes, longestNotes),
    ...('folderId' in value && inFolder('folderId', value.folderId))
  }
}

function checkNewPassword(value: unknown): { newPassword?: string; passwordName?: string } {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || !('text' in value)) throw invalid()
  const name = 'name' in value ? value.name : undefined
  return {
    newPassword: checkText(value.text, longestPassword),
    ...(name !== undefined && { passwordName: checkText(name, longestPasswordName) })
  }
}

/** Nothing for a place at the top. */
function inFolder<Name extends string>(name: Name, id: unknown): Partial<Record<Name, string>> {
  return id === undefined ? {} : ({ [name]: checkId(id) } as Record<Name, string>)
}

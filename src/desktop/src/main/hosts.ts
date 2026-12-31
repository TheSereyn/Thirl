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
import { callsTo, checkText, invalid, type Call } from './calls'
import { parseHostList, parseStoredHosts } from './messages'
import { checkDestination } from './sessions'

/** The calls about saved hosts that the page can make. The engine keeps the hosts. */
export class HostCalls {
  readonly #call: Call

  constructor(connection: () => MessageConnection) {
    this.#call = callsTo(connection)
  }

  read(): Promise<Result<StoredHosts>> {
    return this.#call('hosts/read', undefined, parseStoredHosts)
  }

  /** Returns the list with the new one. A new password goes into the vault. */
  add(details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    const host = { ...checkDetails(details), ...checkNewPassword(newPassword) }
    return this.#call('hosts/add', host, parseHostList)
  }

  /** Replaces every detail of a host. Returns the new list. A new password goes into the vault. */
  change(id: unknown, details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    const host = { id: checkId(id), ...checkDetails(details), ...checkNewPassword(newPassword) }
    return this.#call('hosts/change', host, parseHostList)
  }

  /** Returns what is left. */
  delete(id: unknown): Promise<Result<HostList>> {
    return this.#call('hosts/delete', { id: checkId(id) }, parseHostList)
  }

  /** Makes a folder, at the top or in another one. Returns the list with it. */
  addFolder(name: unknown, parentId?: unknown): Promise<Result<HostList>> {
    const folder = { name: checkText(name, longestFolderName), ...inFolder('parentId', parentId) }
    return this.#call('hosts/addFolder', folder, parseHostList)
  }

  /** Returns the new list. */
  renameFolder(id: unknown, name: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), name: checkText(name, longestFolderName) }
    return this.#call('hosts/renameFolder', folder, parseHostList)
  }

  /** Puts a folder, with all that is in it, into another one, or at the top. Returns the new list. */
  moveFolder(id: unknown, parentId?: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), ...inFolder('parentId', parentId) }
    return this.#call('hosts/moveFolder', folder, parseHostList)
  }

  /**
   * Deletes a folder with all that is in it, unless that is not what the user was told. Returns what is left.
   *
   * @param hosts How many hosts the user was told that it holds, also further inside.
   * @param folders The same for folders.
   */
  deleteFolder(id: unknown, hosts: unknown, folders: unknown): Promise<Result<HostList>> {
    const folder = { id: checkId(id), hosts: checkCount(hosts), folders: checkCount(folders) }
    return this.#call('hosts/deleteFolder', folder, parseHostList)
  }
}

/** Any short text, because the engine knows what there is. */
function checkId(value: unknown): string {
  return checkText(value, 100)
}

function checkDetails(value: unknown): HostDetails {
  const destination = checkDestination(value)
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

function checkCount(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error('Invalid value from the page')
  }
  return Number(value)
}

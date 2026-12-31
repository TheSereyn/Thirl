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

  /** Returns the list with the new one. */
  add(details: unknown): Promise<Result<HostList>> {
    return this.#call('hosts/add', checkDetails(details), parseHostList)
  }

  /** Replaces every detail of a host. Returns the new list. */
  change(id: unknown, details: unknown): Promise<Result<HostList>> {
    return this.#call('hosts/change', { id: checkId(id), ...checkDetails(details) }, parseHostList)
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

  /** Deletes a folder with all that is in it. Returns what is left. */
  deleteFolder(id: unknown): Promise<Result<HostList>> {
    return this.#call('hosts/deleteFolder', { id: checkId(id) }, parseHostList)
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

/** Nothing for a place at the top. */
function inFolder<Name extends string>(name: Name, id: unknown): Partial<Record<Name, string>> {
  return id === undefined ? {} : ({ [name]: checkId(id) } as Record<Name, string>)
}

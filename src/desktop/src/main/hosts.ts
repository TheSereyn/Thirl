import type { MessageConnection } from 'vscode-jsonrpc/node'
import {
  longestFolderName,
  longestHostName,
  longestNotes,
  type HostDetails,
  type HostList,
  type StoredHosts
} from '../shared/hosts'
import { errorCodes, type Result } from '../shared/result'
import type { AgentKeys } from '../shared/session'
import { longestPassword, longestPasswordName } from '../shared/vault'
import { callsTo, checkCount, checkId, checkText, invalid, type Call } from './calls'
import type { KeyAccess } from './keyAccess'
import { parseAgentKeys, parseHostList, parseStoredHosts } from './messages'
import { checkDestination } from './sessions'

/** The calls about saved hosts that the page can make. The engine keeps the hosts. */
export class HostCalls {
  readonly #call: Call
  readonly #keys: KeyAccess

  constructor(connection: () => MessageConnection, keys: KeyAccess) {
    this.#call = callsTo(connection)
    this.#keys = keys
  }

  read(): Promise<Result<StoredHosts>> {
    return this.#call('hosts/read', undefined, (answer) =>
      this.#keys.learn(parseStoredHosts(answer))
    )
  }

  /** Returns the list with the new one. A new password goes into the vault. */
  add(details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    return this.#save('hosts/add', {}, details, newPassword)
  }

  /** Replaces every detail of a host. Returns the new list. A new password goes into the vault. */
  change(id: unknown, details: unknown, newPassword?: unknown): Promise<Result<HostList>> {
    return this.#save('hosts/change', { id: checkId(id) }, details, newPassword)
  }

  /** Asks the user first when the host is to use the agent, and they have not allowed that yet. */
  #save(
    method: string,
    which: { id?: string },
    details: unknown,
    newPassword: unknown
  ): Promise<Result<HostList>> {
    if (wantsAgent(details) && !this.#keys.isAgentAllowed) {
      return this.#keys
        .mayUseAgent()
        .then((isAllowed) =>
          isAllowed
            ? this.#save(method, which, details, newPassword)
            : { ok: false, code: errorCodes.agentNotAllowed }
        )
    }
    const host = {
      ...which,
      ...checkDetails(details, this.#keys),
      ...checkNewPassword(newPassword)
    }
    return this.#change(method, host)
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
    return this.#keys.pickFile()
  }

  /**
   * The keys that the user's SSH agent has. Before the first time, the user has to allow Thirl to use the agent, in a
   * window of the system.
   */
  async listAgentKeys(): Promise<Result<AgentKeys>> {
    if (!(await this.#keys.mayUseAgent())) return { ok: false, code: errorCodes.agentNotAllowed }
    return this.#call('agent/listKeys', undefined, parseAgentKeys)
  }

  /** Every change is answered with the new list. */
  #change(method: string, request: object): Promise<Result<HostList>> {
    return this.#call(method, request, (answer) => this.#keys.learn(parseHostList(answer)))
  }
}

function wantsAgent(details: unknown): boolean {
  return typeof details === 'object' && details !== null && 'agent' in details
}

function checkDetails(value: unknown, keys: KeyAccess): HostDetails {
  const destination = checkDestination(value, keys)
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

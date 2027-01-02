import type { MessageConnection } from 'vscode-jsonrpc/node'
import type { HostList } from '../shared/hosts'
import type { Result } from '../shared/result'
import {
  longestMasterPassword,
  longestPassword,
  longestPasswordName,
  type SavedPassword,
  type VaultState
} from '../shared/vault'
import { callsTo, checkCount, checkId, checkText, nothing, type Call } from './calls'
import type { KeyFiles } from './keyFiles'
import { parseHostList, parsePasswords, parseVaultState } from './messages'

/** The calls about the vault that the page can make. No answer ever holds a password. */
export class VaultCalls {
  readonly #call: Call
  readonly #keyFiles: KeyFiles

  constructor(connection: () => MessageConnection, keyFiles: KeyFiles) {
    this.#call = callsTo(connection)
    this.#keyFiles = keyFiles
  }

  read(): Promise<Result<VaultState>> {
    return this.#call('vault/read', undefined, parseVaultState)
  }

  /** Only an open vault has an answer. */
  listPasswords(): Promise<Result<SavedPassword[]>> {
    return this.#call('vault/listPasswords', undefined, parsePasswords)
  }

  create(masterPassword: unknown): Promise<Result<void>> {
    return this.#call('vault/create', checkMasterPassword(masterPassword), nothing)
  }

  unlock(masterPassword: unknown): Promise<Result<void>> {
    return this.#call('vault/unlock', checkMasterPassword(masterPassword), nothing)
  }

  /** Puts another master password in the place of the current one, and opens the vault. */
  changeMasterPassword(current: unknown, wanted: unknown): Promise<Result<void>> {
    const request = {
      current: checkText(current, longestMasterPassword),
      wanted: checkText(wanted, longestMasterPassword)
    }
    return this.#call('vault/changeMasterPassword', request, nothing)
  }

  renamePassword(id: unknown, name: unknown): Promise<Result<void>> {
    const request = { id: checkId(id), name: checkText(name, longestPasswordName) }
    return this.#call('vault/renamePassword', request, nothing)
  }

  /** Puts another password in the place of a saved one. */
  replacePassword(id: unknown, password: unknown): Promise<Result<void>> {
    const request = { id: checkId(id), password: checkText(password, longestPassword) }
    return this.#call('vault/replacePassword', request, nothing)
  }

  /**
   * Returns the hosts, which do not use it any more.
   *
   * @param hosts How many hosts the user was told that use it, if that is known.
   */
  deletePassword(id: unknown, hosts?: unknown): Promise<Result<HostList>> {
    const request = { id: checkId(id), ...(hosts !== undefined && { hosts: checkCount(hosts) }) }
    return this.#call('vault/deletePassword', request, (answer) =>
      this.#keyFiles.learn(parseHostList(answer))
    )
  }
}

function checkMasterPassword(value: unknown): { masterPassword: string } {
  return { masterPassword: checkText(value, longestMasterPassword) }
}

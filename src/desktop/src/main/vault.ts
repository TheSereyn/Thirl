import type { MessageConnection } from 'vscode-jsonrpc/node'
import type { Result } from '../shared/result'
import { longestMasterPassword, type VaultState } from '../shared/vault'
import { callsTo, checkText, nothing, type Call } from './calls'
import { parseVaultState } from './messages'

/** The calls about the vault that the page can make. No answer ever holds a password. */
export class VaultCalls {
  readonly #call: Call

  constructor(connection: () => MessageConnection) {
    this.#call = callsTo(connection)
  }

  read(): Promise<Result<VaultState>> {
    return this.#call('vault/read', undefined, parseVaultState)
  }

  create(masterPassword: unknown): Promise<Result<void>> {
    return this.#call('vault/create', checkMasterPassword(masterPassword), nothing)
  }

  unlock(masterPassword: unknown): Promise<Result<void>> {
    return this.#call('vault/unlock', checkMasterPassword(masterPassword), nothing)
  }
}

function checkMasterPassword(value: unknown): { masterPassword: string } {
  return { masterPassword: checkText(value, longestMasterPassword) }
}

import type { MessageConnection } from 'vscode-jsonrpc/node'
import {
  longestHostName,
  longestNotes,
  type HostDetails,
  type SavedHost,
  type StoredHosts
} from '../shared/hosts'
import type { Result } from '../shared/result'
import { callsTo, checkText, invalid, type Call } from './calls'
import { parseHosts, parseStoredHosts } from './messages'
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

  /** Returns every host, with the new one. */
  add(details: unknown): Promise<Result<SavedHost[]>> {
    return this.#call('hosts/add', checkDetails(details), parseHosts)
  }
}

function checkDetails(value: unknown): HostDetails {
  const destination = checkDestination(value)
  if (typeof value !== 'object' || value === null || !('name' in value) || !('notes' in value)) {
    throw invalid()
  }
  return {
    ...destination,
    name: checkText(value.name, longestHostName),
    notes: checkText(value.notes, longestNotes)
  }
}

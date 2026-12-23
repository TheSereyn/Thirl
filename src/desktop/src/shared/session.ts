/** The size of the terminal, in characters. */
export interface TerminalSize {
  columns: number
  rows: number
}

export interface HostKey {
  type: string
  fingerprint: string
}

/** What the user decided about a host's key. Only a changed key can be replaced. */
export type HostKeyAnswer = 'cancel' | 'once' | 'trust' | 'replace'

/** Why a session ended. The interface turns each reason into words. */
export type EndReason =
  | 'failed'
  | 'nameNotFound'
  | 'refused'
  | 'noAnswer'
  | 'noSharedAlgorithm'
  | 'signInFailed'
  | 'hostKeyChanged'
  | 'trustedHostsUnavailable'
  | 'closedByHost'
  | 'closedByUser'
  | 'connectionLost'

/** Where a session is in its life. */
export type SessionStatus =
  | { state: 'connecting' }
  | { state: 'awaitingHostKey'; hostKey: HostKey }
  /** A trusted host offered another key. */
  | { state: 'hostKeyChanged'; hostKey: HostKey; trustedKeys: HostKey[] }
  | { state: 'awaitingPassword' }
  | { state: 'connected'; keyExchange: string }
  | { state: 'ended'; reason: EndReason }

export interface SessionChange {
  sessionId: string
  status: SessionStatus
}

export interface OutputBatch {
  /** The bytes the host sent. A character can be split between two batches. */
  data: Uint8Array
  /** There is no more output. */
  completed: boolean
}

/** What a call returns, because an error's code does not survive `ipcMain.handle`. */
export type Result<T> = { ok: true; value: T } | { ok: false; code: number }

/** Matches ErrorCodes in Thirl.Contracts, apart from the first. */
export const errorCodes = {
  engineUnavailable: -1,
  unknownSession: 1002,
  wrongState: 1003,
  invalidHost: 1004,
  invalidPort: 1005,
  invalidUsername: 1006,
  missingUsername: 1007
}

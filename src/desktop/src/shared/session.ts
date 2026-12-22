/** The size of the terminal, in characters. */
export interface TerminalSize {
  columns: number
  rows: number
}

export interface HostKey {
  type: string
  fingerprint: string
}

/** Why a session ended. The interface turns each reason into words. */
export type EndReason =
  'failed' | 'hostKeyChanged' | 'closedByHost' | 'closedByUser' | 'connectionLost'

/** Where a session is in its life. */
export type SessionStatus =
  | { state: 'connecting' }
  | { state: 'awaitingHostKey'; hostKey: HostKey }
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
  invalidAddress: 1004
}

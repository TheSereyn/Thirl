/** The size of the terminal, in characters. */
export interface TerminalSize {
  columns: number
  rows: number
}

export interface HostKey {
  type: string
  fingerprint: string
}

/** The method that protects the keys of a session. */
export interface KeyExchange {
  name: string
  isPostQuantum: boolean
}

/** Something a host asks at sign-in, in its own words. */
export interface HostQuestion {
  text: string
  /** Whether the answer may show while the user types it. */
  isVisible: boolean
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
  | 'noSupportedSignIn'
  | 'hostKeyChanged'
  | 'trustedHostsUnavailable'
  | 'shellEnded'
  | 'closedByHost'
  | 'closedByUser'
  | 'connectionLost'
  /** Reported by the main process, because the engine cannot. */
  | 'engineStopped'

/** Where a session is in its life. */
export type SessionStatus =
  | { state: 'connecting' }
  | { state: 'awaitingHostKey'; hostKey: HostKey }
  /** A trusted host offered another key. */
  | { state: 'hostKeyChanged'; hostKey: HostKey; trustedKeys: HostKey[] }
  /** `again` when the host refused the last password. */
  | { state: 'awaitingPassword'; again: boolean }
  /** The host asks questions of its own, such as for a one-time code. */
  | { state: 'awaitingAnswers'; again: boolean; instruction: string; questions: HostQuestion[] }
  | { state: 'connected'; keyExchange: KeyExchange }
  /** `signInMethods` are the SSH names of what the host wants, for `noSupportedSignIn`. */
  | { state: 'ended'; reason: EndReason; signInMethods: string[] }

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

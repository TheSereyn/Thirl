export type SessionKind = 'ssh' | 'telnet'

/** What a session connects to. */
export interface SessionTarget {
  kind: SessionKind
  /** As the user typed it. Only SSH takes a username. */
  address: string
}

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

/** What protects a session on its way to the host. */
export type Protection =
  | { kind: 'encrypted'; keyExchange: KeyExchange }
  /** Anybody on the way can read and change it. */
  | { kind: 'notEncrypted' }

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
  | 'gaveUp'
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
  | { state: 'connected'; protection: Protection; canBreak: boolean }
  /** The connection dropped for this reason. The engine connects again after the delay. `attempt` counts from 1. */
  | { state: 'waitingToReconnect'; reason: EndReason; attempt: number; delayMilliseconds: number }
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

export const sessionKinds = ['ssh', 'telnet', 'serial'] as const
export type SessionKind = (typeof sessionKinds)[number]

/** What a session connects to. */
export interface Destination {
  kind: SessionKind
  /** As the user typed it. Only SSH takes a username. For a serial port, its name. */
  address: string
  /** How to use a serial port. Only that has it, and needs it. */
  line?: LineSettings
  /** The saved password to sign in with over SSH, by its id. Without it, the user is asked. */
  passwordId?: string
  /** The path of the private key to sign in with over SSH, instead of a password. */
  keyFile?: string
  /** Signs in with the SSH agent over SSH, instead of a password or a key file. */
  agent?: AgentChoice
  /** The user allowed algorithms for this SSH host that are less safe, for when it has no better ones. */
  allowsOlderAlgorithms?: boolean
}

export interface AgentChoice {
  /** The fingerprint of the one key to use. Without it, any key that the agent has. */
  key?: string
}

/** A key that the SSH agent has. */
export interface AgentKey {
  fingerprint: string
  /** Its name in SSH, such as ssh-ed25519. */
  type: string
  /** What the user calls it. Can be empty. */
  comment: string
}

export interface AgentKeys {
  /** Whether an SSH agent answered. */
  isRunning: boolean
  keys: AgentKey[]
}

export const parities = ['none', 'odd', 'even'] as const
export const flowControls = ['none', 'rtsCts', 'xonXoff'] as const

/** How a serial line is used. Both ends have to agree on all but the control lines. */
export interface LineSettings {
  /** Any that the port can do. */
  baudRate: number
  /** From 5 to 8. */
  dataBits: number
  parity: (typeof parities)[number]
  /** 1 or 2. */
  stopBits: number
  flowControl: (typeof flowControls)[number]
  /** Whether each control line is on from the start. */
  dtr: boolean
  rts: boolean
  /** The wait after each pasted line, from 0 to longestPasteWait, for a device that cannot keep up. */
  pasteWaitMilliseconds: number
}

export const longestPasteWait = 1000

/** What most consoles use. */
export const defaultLine: LineSettings = {
  baudRate: 9600,
  dataBits: 8,
  parity: 'none',
  stopBits: 1,
  flowControl: 'none',
  dtr: true,
  rts: true,
  pasteWaitMilliseconds: 50
}

export function isBaudRate(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) < 2 ** 31
}

export const controlLines = ['dtr', 'rts'] as const

export function isPasteWait(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= longestPasteWait
}

/** How many of its lines a paste into a serial port has sent. */
export interface PasteProgress {
  sent: number
  lines: number
}

/** Only for a paste that takes a while. */
export interface PasteChange {
  sessionId: string
  /** Undefined once it is over. The one before that tells whether all of it was sent. */
  progress?: PasteProgress
}

/** A signal to a device on a wire of its own. */
export type ControlLine = (typeof controlLines)[number]

/** Whether the control lines of a serial port are on. */
export interface ControlLines {
  dtr: boolean
  /** Missing while flow control uses it. */
  rts?: boolean
}

/** The group of Linux whose members may use a serial port. */
export interface PortGroup {
  /** Safe to use in a command. */
  name: string
  /** Only /usr/lib/group has it, where nobody can be added. */
  isOnlyInSystemFile: boolean
  /** The user is a member already, and only has to log in again. */
  hasUser: boolean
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
  | {
      kind: 'encrypted'
      keyExchange: KeyExchange
      /** The names of the older algorithms that it relies on. Empty for most. */
      olderAlgorithms: string[]
    }
  /** Anybody on the way can read and change it. */
  | { kind: 'notEncrypted' }
  /** A cable from this computer to the device. */
  | { kind: 'localSerial' }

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
  | 'portNotFound'
  /** On Windows this can also be a lack of permission. */
  | 'portInUse'
  | 'noPermission'
  | 'settingsRefused'
  | 'deviceRemoved'
  /** Reported by the main process, because the engine cannot. */
  | 'engineStopped'

export const keyResults = [
  /** The host did not ask for a key, or not yet. */
  'notWanted',
  'refused',
  /** The host took the key, and wants something else as well. */
  'needsMore',
  'fileNotFound',
  'fileNotReadable',
  /** On another computer, where Windows would sign in to open it. */
  'fileNotLocal',
  'fileDamaged',
  'fileNotSupported',
  'agentNotRunning',
  /** It has no key that Thirl can use. One that is locked says the same. */
  'agentEmpty',
  /** It does not have the key that the user chose for the host. */
  'agentKeyMissing',
  /** It did not sign, for example because the user did not allow it there. */
  'agentDeclined'
] as const

/** What came of the key file or the SSH agent of a host, when it did not sign the user in by itself. */
export type KeyResult = (typeof keyResults)[number]

export const savedPasswordProblems = [
  /** The user did not unlock the vault. */
  'closed',
  'missing',
  /** The vault cannot be read or saved. */
  'unavailable',
  'refused'
] as const

/** Why the saved password of a host did not sign a session in. */
export type SavedPasswordProblem = (typeof savedPasswordProblems)[number]

/** Whether to send a saved password to a host. At least one of the two is the reason to ask. */
export interface PasswordQuestion {
  /** What the user calls the password. */
  name: string
  /** Where it would go, with the port. */
  host: string
  /** The user neither saved it for this host nor agreed to send it there. */
  isOtherHost: boolean
  /** A host refused it. */
  wasRefused: boolean
}

/** Where a session is in its life. */
/** A saved password that the user can update. */
export interface RefusedPassword {
  id: string
  name: string
}

export type SessionStatus =
  | { state: 'connecting' }
  | { state: 'awaitingHostKey'; hostKey: HostKey }
  /** A trusted host offered another key. */
  | { state: 'hostKeyChanged'; hostKey: HostKey; trustedKeys: HostKey[] }
  /** `again` when the host refused the last password. */
  | {
      state: 'awaitingPassword'
      again: boolean
      savedPassword?: SavedPasswordProblem
      /** The saved password that the host refused, also when a typed one was wrong after that. */
      refusedPassword?: RefusedPassword
      /** Only until the user has answered once. */
      keyResult?: KeyResult
    }
  /** The key file has a passphrase. `again` when the last one did not open it. */
  | { state: 'awaitingPassphrase'; again: boolean }
  /** The saved password is needed, and the vault is closed. */
  | { state: 'awaitingUnlock' }
  /** The user decides whether the saved password goes to this host. */
  | { state: 'awaitingSavedPassword'; question: PasswordQuestion }
  /** The host asks questions of its own, such as for a one-time code. */
  | {
      state: 'awaitingAnswers'
      again: boolean
      instruction: string
      questions: HostQuestion[]
      savedPassword?: SavedPasswordProblem
      refusedPassword?: RefusedPassword
      /** Likewise. */
      keyResult?: KeyResult
      /** The answer is a password, so the user can save it. */
      canSavePassword?: boolean
    }
  /**
   * `controlLines` only for a serial port that has them. `canSavePassword` when the user typed a password to save,
   * and the host accepted it.
   */
  | {
      state: 'connected'
      protection: Protection
      canBreak: boolean
      controlLines?: ControlLines
      canSavePassword?: boolean
    }
  /** The connection dropped for this reason. The engine connects again after the delay. `attempt` counts from 1. */
  | { state: 'waitingToReconnect'; reason: EndReason; attempt: number; delayMilliseconds: number }
  /**
   * `signInMethods` are the SSH names of what the host wants, for `noSupportedSignIn`. `portGroup` is for
   * `noPermission`, when it is known. `olderAlgorithms` are the names of those that the host needs, for
   * `noSharedAlgorithm`. Empty when allowing them would not help, and missing when that is not known.
   */
  | {
      state: 'ended'
      reason: EndReason
      signInMethods: string[]
      portGroup?: PortGroup
      olderAlgorithms?: string[]
      keyResult?: KeyResult
    }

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

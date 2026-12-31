import type { SavedHost } from '../../../shared/hosts'
import { errorCodes } from '../../../shared/result'
import type { Destination, PasteProgress, SessionStatus } from '../../../shared/session'

export type OpenFailure =
  | 'invalidHost'
  | 'invalidPort'
  | 'invalidUsername'
  | 'missingUsername'
  | 'unexpectedUsername'
  | 'invalidSerialPort'
  | 'unavailable'

/** @param code The code of the engine's refusal. */
export function openFailureOf(code: number): OpenFailure {
  switch (code) {
    case errorCodes.invalidHost:
      return 'invalidHost'
    case errorCodes.invalidPort:
      return 'invalidPort'
    case errorCodes.invalidUsername:
      return 'invalidUsername'
    case errorCodes.missingUsername:
      return 'missingUsername'
    case errorCodes.unexpectedUsername:
      return 'unexpectedUsername'
    case errorCodes.invalidSerialPort:
      return 'invalidSerialPort'
    default:
      return 'unavailable'
  }
}

/** Where to connect to, with the saved host that it came from. */
export interface LinkedDestination extends Destination {
  host?: HostLink
}

/** The saved host that a session belongs to. */
export interface HostLink {
  id: string
  name: string
  /** How to reach it, as it was saved when the session started. The user can have added a username to that. */
  details: Destination
}

/** What the interface shows about the session with the last destination that the user connected to. */
export interface SessionView extends LinkedDestination {
  /** Where the session with it is, or how it ended. */
  status?: SessionStatus
  /** Counts the changes of status, to tell a question from the same one asked again. */
  step?: number
  /** How far a paste is, while one takes long. */
  paste?: PasteProgress
  /** The terminal still shows what the last session printed, so it can go on there. */
  hasOutput?: boolean
  /** The session had a shell before, so whatever happens now is part of a reconnect. */
  hadShell?: boolean
  /** Why the last address did not lead to a session. */
  openFailure?: OpenFailure
}

/** Only where to connect, of a view or a saved host, which know more. */
export function destinationOf(known: Destination): Destination {
  const { kind, address, line, passwordId } = known
  return { kind, address, line, ...(passwordId !== undefined && { passwordId }) }
}

export function linkedTo({ id, name, ...host }: SavedHost): LinkedDestination {
  const details = destinationOf(host)
  return { ...details, host: { id, name, details } }
}

/** The host was changed since the session started, in a way that only a new session can use. */
export function usesEarlierDetails(view: SessionView, saved: Destination | undefined): boolean {
  if (!saved || !view.host) return false
  return !isSameSession(view.host.details, saved) && !isSameSession(view, saved)
}

/** Whether a session with the one would be the same with the other. The wait in a paste can change in a session, and the saved password only counts at a sign-in. */
export function isSameSession(one: Destination, other: Destination): boolean {
  const fixed = ({ kind, address, line }: Destination): string =>
    JSON.stringify([
      kind,
      address.trim(),
      Object.entries(line ?? {})
        .filter(([name]) => name !== 'pasteWaitMilliseconds')
        .toSorted(([name], [other]) => name.localeCompare(other))
    ])
  return fixed(one) === fixed(other)
}

export function linkedTo({ id, name, ...host }: SavedHost): LinkedDestination {
  const details = destinationOf(host)
  return { ...details, host: { id, name, details } }
}

/** The host was changed since the session started, in a way that only a new session can use. */
export function usesEarlierDetails(view: SessionView, saved: Destination | undefined): boolean {
  if (!saved || !view.host) return false
  return !isSameSession(view.host.details, saved) && !isSameSession(view, saved)
}

/** Whether a session with the one would be the same with the other. The wait in a paste can change in a session. */
export function isSameSession(one: Destination, other: Destination): boolean {
  const fixed = ({ kind, address, line }: Destination): string =>
    JSON.stringify([
      kind,
      address.trim(),
      Object.entries(line ?? {})
        .filter(([name]) => name !== 'pasteWaitMilliseconds')
        .toSorted(([name], [other]) => name.localeCompare(other))
    ])
  return fixed(one) === fixed(other)
}

/** A session that has not ended, or that waits for a username before it can start. */
export function isOpen({ status, openFailure }: SessionView): boolean {
  return status ? status.state !== 'ended' : openFailure === 'missingUsername'
}

/** Anybody on the way to the host can read the session. */
export function isNotEncrypted({ kind, status }: SessionView): boolean {
  return kind === 'telnet' && status !== undefined
}

/** The terminal has something to show: a shell, or the output of one that has gone. */
export function showsTerminal(view: SessionView): boolean {
  const { status, hasOutput, openFailure } = view
  if (isReconnecting(view)) return true
  if (status && status.state !== 'ended') return status.state === 'connected'
  return hasOutput === true && openFailure !== 'missingUsername'
}

/** The session dropped, and Thirl waits or tries to connect again. Not while it asks the user. */
export function isReconnecting({ status, hadShell }: SessionView): boolean {
  return (
    status?.state === 'waitingToReconnect' || (hadShell === true && status?.state === 'connecting')
  )
}

/** How far a session is, as far as its tab is concerned. */
export type Progress =
  'notConnected' | 'connecting' | 'reconnecting' | 'needsUser' | 'connected' | 'ended'

export function progressOf(view: SessionView): Progress {
  const { status, openFailure } = view
  if (!status) return openFailure === 'missingUsername' ? 'needsUser' : 'notConnected'
  switch (status.state) {
    case 'waitingToReconnect':
      return 'reconnecting'
    case 'connecting':
      return isReconnecting(view) ? 'reconnecting' : 'connecting'
    case 'awaitingHostKey':
    case 'hostKeyChanged':
    case 'awaitingUnlock':
    case 'awaitingPassword':
    case 'awaitingAnswers':
      return 'needsUser'
    default:
      return status.state
  }
}

import type { Folder, HostList, SavedHost, StoredHosts } from '../shared/hosts'
import {
  flowControls,
  isBaudRate,
  isPasteWait,
  keyResults,
  parities,
  savedPasswordProblems,
  sessionKinds,
  type AgentChoice,
  type AgentKeys,
  type ControlLines,
  type EndReason,
  type HostKey,
  type HostQuestion,
  type KeyExchange,
  type KeyResult,
  type LineSettings,
  type OutputBatch,
  type PasswordQuestion,
  type RefusedPassword,
  type PasteChange,
  type PortGroup,
  type Protection,
  type SavedPasswordProblem,
  type SessionChange,
  type SessionStatus
} from '../shared/session'
import {
  isFontName,
  isFontSize,
  isLineHeight,
  isTerminalScheme,
  type StoredSettings
} from '../shared/settings'
import { vaultStates, type SavedPassword, type VaultState } from '../shared/vault'

/** What arrives from the engine is unknown until it is checked here. */

export function parseSessionId(value: unknown): string {
  const { sessionId } = asRecord(value)
  return asString(sessionId)
}

export function parseOutput(value: unknown): OutputBatch {
  const { data, completed } = asRecord(value)
  return { data: Buffer.from(asString(data), 'base64'), completed: asBoolean(completed) }
}

export function parsePorts(value: unknown): string[] {
  return asArray(asRecord(value).ports).map(asString)
}

export function parseVaultState(value: unknown): VaultState {
  return asOneOf(vaultStates, asRecord(value).state)
}

export function parsePasswords(value: unknown): SavedPassword[] {
  return asArray(asRecord(value).passwords).map((password) => {
    const { id, name, wasRefused } = asRecord(password)
    return { id: asString(id), name: asString(name), wasRefused: asBoolean(wasRefused) }
  })
}

export function parseStoredHosts(value: unknown): StoredHosts {
  const { isDamaged, passwordsRemovedFrom, arePasswordsStillInFile } = asRecord(value)
  return {
    ...parseHostList(value),
    isDamaged: asBoolean(isDamaged),
    passwordsRemovedFrom: asArray(passwordsRemovedFrom).map(asString),
    arePasswordsStillInFile: asBoolean(arePasswordsStillInFile)
  }
}

export function parseHostList(value: unknown): HostList {
  const { hosts, folders } = asRecord(value)
  return { hosts: asArray(hosts).map(parseHost), folders: asArray(folders).map(parseFolder) }
}

function parseFolder(value: unknown): Folder {
  const { id, name, parentId } = asRecord(value)
  return {
    id: asString(id),
    name: asString(name),
    ...(isThere(parentId) && { parentId: asString(parentId) })
  }
}

function parseHost(value: unknown): SavedHost {
  const host = asRecord(value)
  const { id, name, kind, address, notes, line, folderId } = host
  const { passwordId, keyFile, agent, allowsOlderAlgorithms } = host
  return {
    id: asString(id),
    name: asString(name),
    kind: asOneOf(sessionKinds, kind),
    address: asString(address),
    notes: asString(notes),
    ...(isThere(line) && { line: parseLine(line) }),
    ...(isThere(folderId) && { folderId: asString(folderId) }),
    ...(isThere(passwordId) && { passwordId: asString(passwordId) }),
    ...(isThere(keyFile) && { keyFile: asString(keyFile) }),
    ...(isThere(agent) && { agent: parseAgentChoice(agent) }),
    ...(isThere(allowsOlderAlgorithms) &&
      asBoolean(allowsOlderAlgorithms) && { allowsOlderAlgorithms: true })
  }
}

function parseAgentChoice(value: unknown): AgentChoice {
  const { key } = asRecord(value)
  return isThere(key) ? { key: asString(key) } : {}
}

export function parseAgentKeys(value: unknown): AgentKeys {
  const { isRunning, keys } = asRecord(value)
  return {
    isRunning: asBoolean(isRunning),
    keys: asArray(keys).map((key) => {
      const { fingerprint, type, comment } = asRecord(key)
      return {
        fingerprint: asString(fingerprint),
        type: asString(type),
        comment: asString(comment)
      }
    })
  }
}

function parseLine(value: unknown): LineSettings {
  const line = asRecord(value)
  const { baudRate, pasteWaitMilliseconds } = line
  if (!isBaudRate(baudRate) || !isPasteWait(pasteWaitMilliseconds)) throw unexpected()
  return {
    baudRate,
    dataBits: asCount(line.dataBits),
    parity: asOneOf(parities, line.parity),
    stopBits: asCount(line.stopBits),
    flowControl: asOneOf(flowControls, line.flowControl),
    dtr: asBoolean(line.dtr),
    rts: asBoolean(line.rts),
    pasteWaitMilliseconds
  }
}

export function parseChange(value: unknown): SessionChange {
  const message = asRecord(value)
  return { sessionId: asString(message.sessionId), status: parseStatus(message) }
}

export function parseSettings(value: unknown): StoredSettings {
  const { settings, isUnreadable } = asRecord(value)
  const {
    screenReaderMode,
    keepPasswords,
    terminalScheme,
    terminalFont,
    terminalFontSize,
    terminalLineHeight
  } = asRecord(settings)
  if (
    !isTerminalScheme(terminalScheme) ||
    !isFontName(terminalFont) ||
    !isFontSize(terminalFontSize) ||
    !isLineHeight(terminalLineHeight)
  ) {
    throw unexpected()
  }
  return {
    settings: {
      screenReaderMode: asBoolean(screenReaderMode),
      keepPasswords: asBoolean(keepPasswords),
      terminalScheme,
      terminalFont,
      terminalFontSize,
      terminalLineHeight
    },
    isUnreadable: asBoolean(isUnreadable)
  }
}

/** Those that the engine can report. That it stopped itself is for us to say. */
const endReasons: Record<Exclude<EndReason, 'engineStopped'>, true> = {
  failed: true,
  nameNotFound: true,
  refused: true,
  noAnswer: true,
  noSharedAlgorithm: true,
  signInFailed: true,
  noSupportedSignIn: true,
  hostKeyChanged: true,
  trustedHostsUnavailable: true,
  shellEnded: true,
  closedByHost: true,
  closedByUser: true,
  connectionLost: true,
  gaveUp: true,
  portNotFound: true,
  portInUse: true,
  noPermission: true,
  settingsRefused: true,
  deviceRemoved: true
}

function parseStatus(message: Record<string, unknown>): SessionStatus {
  switch (message.state) {
    case 'connecting':
      return { state: message.state }
    case 'awaitingPassword':
      return {
        state: message.state,
        again: asBoolean(message.again),
        ...parseSavedPassword(message),
        ...parseKeyResult(message.keyResult)
      }
    case 'awaitingPassphrase':
      return { state: message.state, again: asBoolean(message.again) }
    case 'awaitingUnlock':
      return { state: message.state }
    case 'awaitingSavedPassword':
      return { state: message.state, question: parsePasswordQuestion(message.passwordQuestion) }
    case 'awaitingAnswers':
      return {
        state: message.state,
        again: asBoolean(message.again),
        instruction: asString(message.instruction),
        questions: asArray(message.questions).map(parseQuestion),
        ...parseSavedPassword(message),
        ...parseKeyResult(message.keyResult),
        ...parseCanSave(message.canSavePassword)
      }
    case 'awaitingHostKey':
      return { state: message.state, hostKey: parseHostKey(message.hostKey) }
    case 'hostKeyChanged':
      return {
        state: message.state,
        hostKey: parseHostKey(message.hostKey),
        trustedKeys: asArray(message.trustedKeys).map(parseHostKey)
      }
    case 'connected':
      return {
        state: message.state,
        protection: parseProtection(message.protection),
        canBreak: asBoolean(message.canBreak),
        ...(isThere(message.controlLines) && {
          controlLines: parseControlLines(message.controlLines)
        }),
        ...parseCanSave(message.canSavePassword)
      }
    case 'waitingToReconnect':
      return {
        state: message.state,
        reason: asEndReason(message.reason),
        attempt: asCount(message.attempt),
        delayMilliseconds: asCount(message.delayMilliseconds)
      }
    case 'ended':
      return {
        state: message.state,
        reason: asEndReason(message.reason),
        signInMethods: asArray(message.signInMethods).map(asString),
        ...(isThere(message.portGroup) && { portGroup: parsePortGroup(message.portGroup) }),
        ...(isThere(message.olderAlgorithms) && {
          olderAlgorithms: asArray(message.olderAlgorithms).map(asString)
        }),
        ...parseKeyResult(message.keyResult)
      }
    default:
      throw unexpected()
  }
}

function parseSavedPassword({ savedPassword, refusedPassword }: Record<string, unknown>): {
  savedPassword?: SavedPasswordProblem
  refusedPassword?: RefusedPassword
} {
  return {
    ...(isThere(savedPassword) && {
      savedPassword: asOneOf(savedPasswordProblems, savedPassword)
    }),
    ...(isThere(refusedPassword) && { refusedPassword: parseRefusedPassword(refusedPassword) })
  }
}

function parseKeyResult(value: unknown): { keyResult?: KeyResult } {
  return isThere(value) ? { keyResult: asOneOf(keyResults, value) } : {}
}

function parseCanSave(value: unknown): { canSavePassword?: true } {
  return isThere(value) && asBoolean(value) ? { canSavePassword: true } : {}
}

function parseRefusedPassword(value: unknown): RefusedPassword {
  const { id, name } = asRecord(value)
  return { id: asString(id), name: asString(name) }
}

function parsePasswordQuestion(value: unknown): PasswordQuestion {
  const { name, host, isOtherHost, wasRefused } = asRecord(value)
  return {
    name: asString(name),
    host: asString(host),
    isOtherHost: asBoolean(isOtherHost),
    wasRefused: asBoolean(wasRefused)
  }
}

function parseHostKey(value: unknown): HostKey {
  const { type, fingerprint } = asRecord(value)
  return { type: asString(type), fingerprint: asString(fingerprint) }
}

function parseProtection(value: unknown): Protection {
  const { kind, keyExchange, olderAlgorithms } = asRecord(value)
  switch (kind) {
    case 'encrypted':
      return {
        kind,
        keyExchange: parseKeyExchange(keyExchange),
        olderAlgorithms: asArray(olderAlgorithms).map(asString)
      }
    case 'notEncrypted':
    case 'localSerial':
      return { kind }
    default:
      throw unexpected()
  }
}

export function parsePasteChange(value: unknown): PasteChange {
  const { sessionId, progress } = asRecord(value)
  if (!isThere(progress)) return { sessionId: asString(sessionId) }
  const { sent, lines } = asRecord(progress)
  return {
    sessionId: asString(sessionId),
    progress: { sent: asCount(sent), lines: asCount(lines) }
  }
}

function parseControlLines(value: unknown): ControlLines {
  const { dtr, rts } = asRecord(value)
  return { dtr: asBoolean(dtr), ...(isThere(rts) && { rts: asBoolean(rts) }) }
}

function parsePortGroup(value: unknown): PortGroup {
  const { name, isOnlyInSystemFile, hasUser } = asRecord(value)
  return {
    name: asString(name),
    isOnlyInSystemFile: asBoolean(isOnlyInSystemFile),
    hasUser: asBoolean(hasUser)
  }
}

function parseKeyExchange(value: unknown): KeyExchange {
  const { name, isPostQuantum } = asRecord(value)
  return { name: asString(name), isPostQuantum: asBoolean(isPostQuantum) }
}

function parseQuestion(value: unknown): HostQuestion {
  const { text, isVisible } = asRecord(value)
  return { text: asString(text), isVisible: asBoolean(isVisible) }
}

function asEndReason(value: unknown): EndReason {
  const reason = asString(value)
  if (!isEndReason(reason)) throw unexpected()
  return reason
}

function isEndReason(value: string): value is EndReason {
  return Object.hasOwn(endReasons, value)
}

/** The engine sends null for what does not apply. */
function isThere(value: unknown): boolean {
  return value !== undefined && value !== null
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw unexpected()
  return { ...value }
}

function asOneOf<T>(known: readonly T[], value: unknown): T {
  const found = known.find((one) => one === value)
  if (found === undefined) throw unexpected()
  return found
}

function asString(value: unknown): string {
  if (typeof value !== 'string') throw unexpected()
  return value
}

function asCount(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 0) throw unexpected()
  return Number(value)
}

function asBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw unexpected()
  return value
}

function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw unexpected()
  return value
}

function unexpected(): Error {
  return new Error('Unexpected message from the engine')
}

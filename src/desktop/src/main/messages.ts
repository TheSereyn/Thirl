import type {
  EndReason,
  HostKey,
  OutputBatch,
  SessionChange,
  SessionStatus
} from '../shared/session'

/** What arrives from the engine is unknown until it is checked here. */

export function parseSessionId(value: unknown): string {
  const { sessionId } = asRecord(value)
  return asString(sessionId)
}

export function parseOutput(value: unknown): OutputBatch {
  const { data, completed } = asRecord(value)
  if (typeof completed !== 'boolean') throw unexpected()
  return { data: Buffer.from(asString(data), 'base64'), completed }
}

export function parseChange(value: unknown): SessionChange {
  const message = asRecord(value)
  return { sessionId: asString(message.sessionId), status: parseStatus(message) }
}

const endReasons: Record<EndReason, true> = {
  failed: true,
  nameNotFound: true,
  refused: true,
  noAnswer: true,
  noSharedAlgorithm: true,
  signInFailed: true,
  hostKeyChanged: true,
  trustedHostsUnavailable: true,
  closedByHost: true,
  closedByUser: true,
  connectionLost: true
}

function parseStatus(message: Record<string, unknown>): SessionStatus {
  switch (message.state) {
    case 'connecting':
    case 'awaitingPassword':
      return { state: message.state }
    case 'awaitingHostKey':
      return { state: message.state, hostKey: parseHostKey(message.hostKey) }
    case 'hostKeyChanged': {
      if (!Array.isArray(message.trustedKeys)) throw unexpected()
      return {
        state: message.state,
        hostKey: parseHostKey(message.hostKey),
        trustedKeys: message.trustedKeys.map(parseHostKey)
      }
    }
    case 'connected':
      return { state: message.state, keyExchange: asString(message.keyExchange) }
    case 'ended': {
      const reason = asString(message.reason)
      if (!isEndReason(reason)) throw unexpected()
      return { state: message.state, reason }
    }
    default:
      throw unexpected()
  }
}

function parseHostKey(value: unknown): HostKey {
  const { type, fingerprint } = asRecord(value)
  return { type: asString(type), fingerprint: asString(fingerprint) }
}

function isEndReason(value: string): value is EndReason {
  return Object.hasOwn(endReasons, value)
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw unexpected()
  return { ...value }
}

function asString(value: unknown): string {
  if (typeof value !== 'string') throw unexpected()
  return value
}

function unexpected(): Error {
  return new Error('Unexpected message from the engine')
}

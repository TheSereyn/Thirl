import { expect, test } from 'vitest'
import { parseChange, parseOutput, parseSessionId } from './messages'

test('parseOutput keeps the bytes of a split character', () => {
  const batch = parseOutput({
    data: Buffer.from([0x3c, 0xc3]).toString('base64'),
    completed: false
  })

  expect([...batch.data]).toEqual([0x3c, 0xc3])
  expect(batch.completed).toBe(false)
})

test('parseChange keeps the trusted keys next to a changed one', () => {
  const hostKey = { type: 'ssh-ed25519', fingerprint: 'SHA256:new' }
  const trustedKeys = [{ type: 'ssh-rsa', fingerprint: 'SHA256:old' }]

  expect(parseChange({ sessionId: 's', state: 'hostKeyChanged', hostKey, trustedKeys })).toEqual({
    sessionId: 's',
    status: { state: 'hostKeyChanged', hostKey, trustedKeys }
  })
  expect(() => parseChange({ sessionId: 's', state: 'hostKeyChanged', hostKey })).toThrow()
})

test('parseChange keeps only what belongs to the state', () => {
  const hostKey = { type: 'ssh-ed25519', fingerprint: 'SHA256:x' }
  const change = { sessionId: 's', hostKey, protection: null, reason: null, extra: 1 }
  const questions = [{ text: 'Code:', isVisible: false }]

  expect(parseChange({ ...change, state: 'awaitingHostKey' })).toEqual({
    sessionId: 's',
    status: { state: 'awaitingHostKey', hostKey }
  })
  expect(
    parseChange({ ...change, state: 'ended', reason: 'closedByHost', signInMethods: [] })
  ).toEqual({
    sessionId: 's',
    status: { state: 'ended', reason: 'closedByHost', signInMethods: [] }
  })
  const connected = {
    state: 'connected',
    protection: { kind: 'notEncrypted', keyExchange: null },
    canBreak: true
  }
  expect(parseChange({ ...change, ...connected })).toEqual({
    sessionId: 's',
    status: { ...connected, protection: { kind: 'notEncrypted' } }
  })
  const waiting = { state: 'waitingToReconnect', reason: 'connectionLost', attempt: 2 }
  expect(parseChange({ ...change, ...waiting, delayMilliseconds: 2100 })).toEqual({
    sessionId: 's',
    status: { ...waiting, delayMilliseconds: 2100 }
  })
  const asked = { state: 'awaitingAnswers', again: true, instruction: 'Two steps', questions }
  expect(parseChange({ ...change, ...asked })).toEqual({ sessionId: 's', status: asked })
})

test.each([
  null,
  {},
  { sessionId: 's', state: 'flying' },
  { sessionId: 's', state: 'awaitingHostKey', hostKey: null },
  { sessionId: 's', state: 'connected', protection: null, canBreak: false },
  { sessionId: 's', state: 'connected', protection: { kind: 'encrypted' }, canBreak: false },
  { sessionId: 's', state: 'connected', protection: { kind: 'secret' }, canBreak: false },
  { sessionId: 's', state: 'connected', protection: { kind: 'notEncrypted' } },
  { sessionId: 's', state: 'ended', reason: 'toString', signInMethods: [] },
  { sessionId: 's', state: 'ended', reason: 'noSupportedSignIn', signInMethods: [1] },
  { sessionId: 's', state: 'waitingToReconnect', reason: 'connectionLost', attempt: 1 },
  { sessionId: 's', state: 'waitingToReconnect', reason: 'x', attempt: 1, delayMilliseconds: 1 },
  { sessionId: 's', state: 'awaitingPassword', again: null },
  { sessionId: 's', state: 'awaitingAnswers', again: false, instruction: '', questions: ['Code:'] },
  { sessionId: 1, state: 'connecting' }
])('parseChange rejects %j', (value) => {
  expect(() => parseChange(value)).toThrow()
})

test('parseSessionId and parseOutput reject what they do not know', () => {
  expect(() => parseSessionId({ id: 's' })).toThrow()
  expect(() => parseOutput({ data: 'eA==' })).toThrow()
  expect(() => parseOutput({ data: 1, completed: true })).toThrow()
})

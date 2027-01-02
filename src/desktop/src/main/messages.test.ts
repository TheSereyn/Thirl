import { expect, test } from 'vitest'
import { parseChange, parseOutput, parsePasteChange, parsePorts, parseSessionId } from './messages'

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
  expect(parseChange({ ...change, ...connected, canSavePassword: false })).toEqual({
    sessionId: 's',
    status: { ...connected, protection: { kind: 'notEncrypted' } }
  })
  expect(parseChange({ ...change, ...connected, canSavePassword: true }).status).toMatchObject({
    canSavePassword: true
  })
  const waiting = { state: 'waitingToReconnect', reason: 'connectionLost', attempt: 2 }
  expect(parseChange({ ...change, ...waiting, delayMilliseconds: 2100 })).toEqual({
    sessionId: 's',
    status: { ...waiting, delayMilliseconds: 2100 }
  })
  const asked = {
    state: 'awaitingAnswers',
    again: true,
    instruction: 'Two steps',
    questions,
    refusedPassword: { id: 'p1', name: 'Lab' }
  }
  expect(parseChange({ ...change, ...asked })).toEqual({ sessionId: 's', status: asked })
})

test('parseChange names the older algorithms of a connection', () => {
  const keyExchange = { name: 'curve25519-sha256', isPostQuantum: false }
  const protection = { kind: 'encrypted', keyExchange, olderAlgorithms: ['aes128-cbc'] }
  const change = { sessionId: 's', state: 'connected', canBreak: false }

  expect(parseChange({ ...change, protection }).status).toMatchObject({ protection })
  for (const olderAlgorithms of [undefined, null, 'aes128-cbc', [1]]) {
    const wrong = { ...protection, olderAlgorithms }
    expect(() => parseChange({ ...change, protection: wrong })).toThrow('Unexpected message')
  }
})

test('parseChange keeps what belongs to a serial port', () => {
  const change = { sessionId: 's', portGroup: null, controlLines: null }
  const connected = { state: 'connected', protection: { kind: 'localSerial' }, canBreak: true }
  const ended = { state: 'ended', reason: 'noPermission', signInMethods: [] }
  const portGroup = { name: 'dialout', isOnlyInSystemFile: true, hasUser: false }

  expect(parseChange({ ...change, ...connected }).status).toEqual(connected)
  const controlLines = { dtr: true, rts: false }
  expect(parseChange({ ...change, ...connected, controlLines }).status).toEqual({
    ...connected,
    controlLines
  })
  expect(
    parseChange({ ...change, ...connected, controlLines: { dtr: true, rts: null } }).status
  ).toEqual({ ...connected, controlLines: { dtr: true } })
  expect(parseChange({ ...change, ...ended }).status).toEqual(ended)
  expect(parseChange({ ...change, ...ended, portGroup }).status).toEqual({ ...ended, portGroup })
  for (const olderAlgorithms of [[], ['ssh-rsa']]) {
    const older = { ...ended, olderAlgorithms }
    expect(parseChange({ ...change, ...older }).status).toEqual(older)
  }
  expect(() => parseChange({ ...change, ...ended, olderAlgorithms: [1] })).toThrow()
})

test('parseChange tells why a saved password was not used, and that the vault is closed', () => {
  const asked = { state: 'awaitingPassword', again: false }
  expect(parseChange({ sessionId: 's', ...asked, savedPassword: 'refused' }).status).toEqual({
    ...asked,
    savedPassword: 'refused'
  })
  expect(parseChange({ sessionId: 's', ...asked, savedPassword: null }).status).toEqual(asked)
  const question = { name: 'Lab', host: 'switch-1:22', isOtherHost: true, wasRefused: false }
  const asking = { sessionId: 's', state: 'awaitingSavedPassword', passwordQuestion: question }
  expect(parseChange(asking).status).toEqual({ state: 'awaitingSavedPassword', question })
  expect(() => parseChange({ ...asking, passwordQuestion: null })).toThrow('Unexpected message')
  expect(parseChange({ sessionId: 's', state: 'awaitingUnlock' }).status).toEqual({
    state: 'awaitingUnlock'
  })
})

test('parsePasteChange tells how far a paste is, or that it is over', () => {
  const progress = { sent: 3, lines: 10 }
  expect(parsePasteChange({ sessionId: 's', progress })).toEqual({ sessionId: 's', progress })
  expect(parsePasteChange({ sessionId: 's', progress: null })).toEqual({ sessionId: 's' })
  expect(() => parsePasteChange({ sessionId: 's', progress: { sent: 3 } })).toThrow()
  expect(() => parsePasteChange({ progress })).toThrow()
})

test('parsePorts accepts only names', () => {
  expect(parsePorts({ ports: ['COM3'] })).toEqual(['COM3'])
  expect(() => parsePorts({ ports: [3] })).toThrow()
  expect(() => parsePorts(null)).toThrow()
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
  {
    sessionId: 's',
    state: 'connected',
    protection: { kind: 'localSerial' },
    canBreak: true,
    controlLines: { dtr: 'on', rts: null }
  },
  {
    sessionId: 's',
    state: 'ended',
    reason: 'noPermission',
    signInMethods: [],
    portGroup: { name: 'dialout' }
  },
  { sessionId: 's', state: 'ended', reason: 'toString', signInMethods: [] },
  { sessionId: 's', state: 'ended', reason: 'noSupportedSignIn', signInMethods: [1] },
  { sessionId: 's', state: 'waitingToReconnect', reason: 'connectionLost', attempt: 1 },
  { sessionId: 's', state: 'waitingToReconnect', reason: 'x', attempt: 1, delayMilliseconds: 1 },
  { sessionId: 's', state: 'awaitingPassword', again: null },
  { sessionId: 's', state: 'awaitingPassword', again: false, savedPassword: 'toString' },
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

test('parseChange passes on what came of a key file, and refuses what it does not know', () => {
  const asked = { state: 'awaitingPassword', again: false, keyResult: 'refused' }
  const questions = { state: 'awaitingAnswers', again: false, instruction: '', questions: [] }
  const ended = { state: 'ended', reason: 'signInFailed', signInMethods: [] }

  for (const status of [
    asked,
    { ...questions, keyResult: 'needsMore' },
    { ...ended, keyResult: 'fileNotFound' },
    { state: 'awaitingPassphrase', again: true }
  ]) {
    expect(parseChange({ sessionId: 's', ...status })).toEqual({ sessionId: 's', status })
  }
  expect(() => parseChange({ sessionId: 's', ...asked, keyResult: 'toString' })).toThrow()
  expect(() => parseChange({ sessionId: 's', state: 'awaitingPassphrase' })).toThrow()
})

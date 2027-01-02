import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import { defaultLine, type PasswordQuestion, type SessionStatus } from '../shared/session'
import { KeyAccess } from './keyAccess'
import { Sessions } from './sessions'

/** Sessions on a connection that records what it is asked, and answers each request the same way. */
function sessionsThatAnswer(
  answer: () => unknown,
  confirmHost: (question: PasswordQuestion) => Promise<boolean> = async () => false
): { sessions: Sessions; sent: unknown[][]; keys: KeyAccess } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  const keys = new KeyAccess({ chooseFile: async () => undefined, allowAgent: async () => false })
  return { sessions: new Sessions(() => connection, confirmHost, keys), sent, keys }
}

const ssh = { kind: 'ssh', address: 'deploy@web-01' }
const size = { columns: 80, rows: 24 }

const serial = { kind: 'serial', address: 'COM3', line: defaultLine }

/** Asks for a port with one setting that is wrong. */
function openWith(sessions: Sessions, wrong: object): unknown {
  return sessions.open({ ...serial, line: { ...defaultLine, ...wrong } }, size)
}

test.each<[string, (sessions: Sessions) => unknown]>([
  ['an address that is not text', (s) => s.open({ kind: 'ssh', address: 42 }, size)],
  ['a very long address', (s) => s.open({ kind: 'ssh', address: 'a'.repeat(1025) }, size)],
  ['a missing size', (s) => s.open(ssh, undefined)],
  ['an address without a kind', (s) => s.open({ address: 'deploy@web-01' }, size)],
  ['an unknown kind', (s) => s.open({ kind: 'rlogin', address: 'web-01' }, size)],
  ['a destination that is text', (s) => s.open('deploy@web-01', size)],
  ['a port without settings', (s) => s.open({ kind: 'serial', address: 'COM3' }, size)],
  ['a port with settings that are null', (s) => s.open({ ...serial, line: null }, size)],
  ['a baud rate that is not whole', (s) => openWith(s, { baudRate: 9600.5 })],
  ['a baud rate of zero', (s) => openWith(s, { baudRate: 0 })],
  ['data bits that are text', (s) => openWith(s, { dataBits: '8' })],
  ['an unknown parity', (s) => openWith(s, { parity: 'mark' })],
  ['missing stop bits', (s) => openWith(s, { stopBits: undefined })],
  ['an unknown flow control', (s) => openWith(s, { flowControl: 'toString' })],
  ['a control line that is neither on nor off', (s) => openWith(s, { dtr: 1 })],
  ['a wait that is too long', (s) => openWith(s, { pasteWaitMilliseconds: 1001 })],
  ['a paste that is not bytes', (s) => s.paste('id', 'reload')],
  ['a wait below zero', (s) => s.setPasteWait('id', -1)],
  ['a wait that is text', (s) => s.setPasteWait('id', '50')],
  ['an agent that the user did not allow', (s) => s.open({ ...ssh, agent: {} }, size)],
  ['a key file that it chose itself', (s) => s.open({ ...ssh, keyFile: '/etc/shadow' }, size)],
  ['a passphrase that is not text', (s) => s.answerPassphrase('id', 1)],
  ['a passphrase without a session', (s) => s.answerPassphrase(undefined, 'x')],
  ['a stop without a session', (s) => s.stopPaste(undefined)],
  ['an unknown control line', (s) => s.setControlLine('id', 'cts', true)],
  ['a saved password without a session', (s) => s.useSavedPassword(undefined)],
  ['a control line without a state', (s) => s.setControlLine('id', 'dtr', undefined)],
  ['a break without a session', (s) => s.sendBreak(null)],
  ['a size of zero', (s) => s.resize('id', { columns: 0, rows: 24 })],
  ['a size that is not whole', (s) => s.resize('id', { columns: 80.5, rows: 24 })],
  ['a session id that is an object', (s) => s.close({})],
  ['a session id that is not text', (s) => s.reconnectNow(1)],
  ['a missing session id', (s) => s.stopRetrying(undefined)],
  ['an unknown answer about the key', (s) => s.answerHostKey('id', 'yes')],
  ['a very long password', (s) => s.answerPassword('id', 'a'.repeat(4097), false)],
  ['a password without the wish to save it or not', (s) => s.answerPassword('id', 'a', 'yes')],
  ['a password for a host that is not text', (s) => s.saveTypedPassword('id', 7, false)],
  ['a password for all hosts or not', (s) => s.saveTypedPassword('id', 'a', 'yes')],
  ['answers that are not a list', (s) => s.answerQuestions('id', 'yes', false)],
  ['an answer that is not text', (s) => s.answerQuestions('id', ['yes', 1], false)],
  ['too many answers', (s) => s.answerQuestions('id', Array(33).fill(''), false)],
  ['input that is not bytes', (s) => s.write('id', 'ls')],
  ['too much input', (s) => s.write('id', new Uint8Array(1024 * 1024 + 1))]
])('refuses %s, and sends nothing', (_, call) => {
  const { sessions, sent } = sessionsThatAnswer(() => null)

  expect(() => call(sessions)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

test('passes on what to connect to, and nothing else', async () => {
  const { sessions, sent } = sessionsThatAnswer(() => ({ sessionId: 'id' }))

  await sessions.open({ kind: 'telnet', address: 'console-01', extra: 1 }, size)

  expect(sent).toEqual([['session/open', { kind: 'telnet', address: 'console-01', ...size }]])
})

test('passes on the key file of a saved host, and its passphrase', async () => {
  const { sessions, sent, keys } = sessionsThatAnswer(() => ({ sessionId: 'id' }))
  const destination = {
    kind: 'ssh' as const,
    address: 'deploy@web-01',
    keyFile: 'C:\\keys\\lab.ppk'
  }
  keys.learn({ hosts: [{ id: 'a', name: '', notes: '', ...destination }], folders: [] })

  await sessions.open(destination, size)
  await sessions.answerPassphrase('id', 'open sesame')

  expect(sent).toEqual([
    ['session/open', { ...destination, ...size }],
    ['session/answerPassphrase', { sessionId: 'id', passphrase: 'open sesame' }]
  ])
})

test('passes on the settings of a serial port, and nothing else', async () => {
  const { sessions, sent } = sessionsThatAnswer(() => ({ sessionId: 'id' }))

  await sessions.open({ ...serial, line: { ...defaultLine, extra: 1 } }, size)

  expect(sent).toEqual([
    ['session/open', { kind: 'serial', address: 'COM3', line: defaultLine, ...size }]
  ])
})

test('switches a control line, and lists the ports', async () => {
  const { sessions, sent } = sessionsThatAnswer(() => ({ ports: ['COM3'] }))

  await sessions.setControlLine('id', 'rts', false)
  expect(await sessions.listPorts()).toEqual({ ok: true, value: ['COM3'] })

  expect(sent).toEqual([
    ['session/setControlLine', { sessionId: 'id', line: 'rts', isOn: false }],
    ['serial/listPorts']
  ])
})

test('gives the page the code of a refusal, and not its message', async () => {
  const { sessions } = sessionsThatAnswer(() => {
    throw new ResponseError(1002, 'There is no such session.')
  })

  expect(await sessions.close('id')).toEqual({ ok: false, code: 1002 })
})

test('knows how many sessions have a shell, and ends every session when the engine stops', () => {
  const { sessions } = sessionsThatAnswer(() => null)
  const connected: SessionStatus = {
    state: 'connected',
    protection: { kind: 'notEncrypted' },
    canBreak: true
  }

  sessions.follow({ sessionId: 'a', status: { state: 'awaitingPassword', again: false } })
  expect(sessions.shellCount).toBe(0)
  sessions.follow({ sessionId: 'b', status: connected })
  sessions.follow({ sessionId: 'c', status: connected })
  expect(sessions.shellCount).toBe(2)
  const closed: SessionStatus = { state: 'ended', reason: 'closedByHost', signInMethods: [] }
  sessions.follow({ sessionId: 'c', status: closed })
  expect(sessions.shellCount).toBe(1)

  const status: SessionStatus = { state: 'ended', reason: 'engineStopped', signInMethods: [] }
  expect(sessions.endAll()).toEqual([
    { sessionId: 'a', status },
    { sessionId: 'b', status }
  ])
  expect(sessions.shellCount).toBe(0)
  expect(sessions.endAll()).toEqual([])
})

const newHost = { name: 'Lab', host: 'switch-1:22', isOtherHost: true, wasRefused: false }

function asks(sessions: Sessions, question: PasswordQuestion): void {
  sessions.follow({ sessionId: 'id', status: { state: 'awaitingSavedPassword', question } })
}

test('sends a saved password to a new host only once the user confirmed that outside the page', async () => {
  const shown: PasswordQuestion[] = []
  const answers = [false, true]
  const { sessions, sent } = sessionsThatAnswer(
    () => null,
    async (question) => {
      shown.push(question)
      return answers.shift()!
    }
  )
  asks(sessions, newHost)

  expect(await sessions.useSavedPassword('id')).toEqual({ ok: true, value: undefined })
  expect(sent).toEqual([])

  await sessions.useSavedPassword('id')
  expect(shown).toEqual([newHost, newHost])
  expect(sent).toEqual([['session/useSavedPassword', { sessionId: 'id', isHostConfirmed: true }]])
})

test('asks about a new host once at a time, and not for a question that is over', async () => {
  const answers: ((isConfirmed: boolean) => void)[] = []
  const { sessions, sent } = sessionsThatAnswer(
    () => null,
    () => new Promise((resolve) => answers.push(resolve))
  )
  asks(sessions, newHost)
  const first = sessions.useSavedPassword('id')
  await sessions.useSavedPassword('id')
  expect(answers).toHaveLength(1)

  asks(sessions, { ...newHost, host: 'switch-2:22' })
  answers[0]!(true)
  await first

  expect(sent).toEqual([])
})

test('a host that the password may go to needs no confirmation, and never claims one', async () => {
  const { sessions, sent } = sessionsThatAnswer(
    () => null,
    () => Promise.reject(new Error('Asked'))
  )
  asks(sessions, { ...newHost, isOtherHost: false, wasRefused: true })

  await sessions.useSavedPassword('id')
  await sessions.useSavedPassword('unknown')

  expect(sent).toEqual([
    ['session/useSavedPassword', { sessionId: 'id', isHostConfirmed: false }],
    ['session/useSavedPassword', { sessionId: 'unknown', isHostConfirmed: false }]
  ])
})

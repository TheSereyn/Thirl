import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import type { SessionStatus } from '../shared/session'
import { Sessions } from './sessions'

/** Sessions on a connection that records what it is asked, and answers each request the same way. */
function sessionsThatAnswer(answer: () => unknown): { sessions: Sessions; sent: unknown[][] } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  return { sessions: new Sessions(() => connection), sent }
}

const size = { columns: 80, rows: 24 }

test.each<[string, (sessions: Sessions) => unknown]>([
  ['an address that is not text', (s) => s.open(42, size)],
  ['a very long address', (s) => s.open('a'.repeat(1025), size)],
  ['a missing size', (s) => s.open('deploy@web-01', undefined)],
  ['a size of zero', (s) => s.resize('id', { columns: 0, rows: 24 })],
  ['a size that is not whole', (s) => s.resize('id', { columns: 80.5, rows: 24 })],
  ['a session id that is an object', (s) => s.close({})],
  ['a session id that is not text', (s) => s.reconnectNow(1)],
  ['a missing session id', (s) => s.stopRetrying(undefined)],
  ['an unknown answer about the key', (s) => s.answerHostKey('id', 'yes')],
  ['a very long password', (s) => s.answerPassword('id', 'a'.repeat(4097))],
  ['answers that are not a list', (s) => s.answerQuestions('id', 'yes')],
  ['an answer that is not text', (s) => s.answerQuestions('id', ['yes', 1])],
  ['too many answers', (s) => s.answerQuestions('id', Array(33).fill(''))],
  ['input that is not bytes', (s) => s.write('id', 'ls')],
  ['too much input', (s) => s.write('id', new Uint8Array(1024 * 1024 + 1))]
])('refuses %s, and sends nothing', (_, call) => {
  const { sessions, sent } = sessionsThatAnswer(() => null)

  expect(() => call(sessions)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

test('gives the page the code of a refusal, and not its message', async () => {
  const { sessions } = sessionsThatAnswer(() => {
    throw new ResponseError(1002, 'There is no such session.')
  })

  expect(await sessions.close('id')).toEqual({ ok: false, code: 1002 })
})

test('knows how many sessions have a shell, and ends every session when the engine stops', () => {
  const { sessions } = sessionsThatAnswer(() => null)
  const keyExchange = { name: 'mlkem768x25519-sha256', isPostQuantum: true }

  sessions.follow({ sessionId: 'a', status: { state: 'awaitingPassword', again: false } })
  expect(sessions.shellCount).toBe(0)
  sessions.follow({ sessionId: 'b', status: { state: 'connected', keyExchange } })
  sessions.follow({ sessionId: 'c', status: { state: 'connected', keyExchange } })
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

import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import {
  errorCodes,
  type HostKeyAnswer,
  type OutputBatch,
  type Result,
  type SessionChange,
  type SessionStatus,
  type TerminalSize
} from '../shared/session'
import { parseOutput, parseSessionId } from './messages'

const hostKeyAnswers: HostKeyAnswer[] = ['cancel', 'once', 'trust', 'replace']

/**
 * The calls about sessions that the page can make. Each one checks what the page sent, passes it to
 * the engine, and checks the answer.
 */
export class Sessions {
  readonly #connection: () => MessageConnection
  /** The sessions that have not ended. */
  readonly #live = new Map<string, SessionStatus['state']>()

  constructor(connection: () => MessageConnection) {
    this.#connection = connection
  }

  /** How many shells closing Thirl would end. */
  get shellCount(): number {
    return [...this.#live.values()].filter((state) => state === 'connected').length
  }

  /** Remembers a change that the engine announced. */
  follow({ sessionId, status }: SessionChange): void {
    if (status.state === 'ended') this.#live.delete(sessionId)
    else this.#live.set(sessionId, status.state)
  }

  /** Forgets every session, because the engine stopped. Returns the changes that it can no longer announce. */
  endAll(): SessionChange[] {
    const ids = [...this.#live.keys()]
    this.#live.clear()
    return ids.map((sessionId) => ({
      sessionId,
      status: { state: 'ended', reason: 'engineStopped', signInMethods: [] }
    }))
  }

  open(address: unknown, size: unknown): Promise<Result<string>> {
    const request = { address: checkText(address, 1024), ...checkSize(size) }
    return this.#call('session/open', request, (answer) => {
      const id = parseSessionId(answer)
      // The engine can stop before it announces the first change.
      if (!this.#live.has(id)) this.#live.set(id, 'connecting')
      return id
    })
  }

  answerHostKey(sessionId: unknown, answer: unknown): Promise<Result<void>> {
    if (!hostKeyAnswers.some((known) => known === answer)) throw invalid()
    return this.#call('session/answerHostKey', { sessionId: checkId(sessionId), answer }, nothing)
  }

  answerPassword(sessionId: unknown, password: unknown): Promise<Result<void>> {
    const request = { sessionId: checkId(sessionId), password: checkText(password, 4096) }
    return this.#call('session/answerPassword', request, nothing)
  }

  answerQuestions(sessionId: unknown, answers: unknown): Promise<Result<void>> {
    if (!Array.isArray(answers) || answers.length > 32) throw invalid()
    const request = {
      sessionId: checkId(sessionId),
      answers: answers.map((answer) => checkText(answer, 4096))
    }
    return this.#call('session/answerQuestions', request, nothing)
  }

  write(sessionId: unknown, data: unknown): Promise<Result<void>> {
    if (!(data instanceof Uint8Array) || data.length > 1024 * 1024) throw invalid()
    const request = { sessionId: checkId(sessionId), data: Buffer.from(data).toString('base64') }
    return this.#call('session/write', request, nothing)
  }

  resize(sessionId: unknown, size: unknown): Promise<Result<void>> {
    const request = { sessionId: checkId(sessionId), ...checkSize(size) }
    return this.#call('session/resize', request, nothing)
  }

  readOutput(sessionId: unknown): Promise<Result<OutputBatch>> {
    return this.#call('session/readOutput', { sessionId: checkId(sessionId) }, parseOutput)
  }

  close(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/close', { sessionId: checkId(sessionId) }, nothing)
  }

  /** The page gets a code, never the message of an error, which can hold paths or data. */
  async #call<T>(
    method: string,
    request: object,
    parse: (answer: unknown) => T
  ): Promise<Result<T>> {
    try {
      return { ok: true, value: parse(await this.#connection().sendRequest(method, request)) }
    } catch (error) {
      if (error instanceof ResponseError) return { ok: false, code: error.code }
      console.error(`${method} failed:`, error instanceof Error ? error.message : error)
      return { ok: false, code: errorCodes.engineUnavailable }
    }
  }
}

function nothing(): void {
  // The engine answers these calls without a value.
}

function checkText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength) throw invalid()
  return value
}

function checkId(value: unknown): string {
  return checkText(value, 64)
}

function checkSize(value: unknown): TerminalSize {
  if (typeof value !== 'object' || value === null || !('columns' in value) || !('rows' in value)) {
    throw invalid()
  }
  const { columns, rows } = value
  if (!isCount(columns) || !isCount(rows)) throw invalid()
  return { columns, rows }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10_000
}

function invalid(): Error {
  return new Error('Invalid value from the page')
}

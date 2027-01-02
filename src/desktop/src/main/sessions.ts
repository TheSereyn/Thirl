import type { MessageConnection } from 'vscode-jsonrpc/node'
import type { HostList } from '../shared/hosts'
import type { Result } from '../shared/result'
import {
  controlLines,
  flowControls,
  isBaudRate,
  isPasteWait,
  parities,
  sessionKinds,
  type Destination,
  type HostKeyAnswer,
  type LineSettings,
  type OutputBatch,
  type PasswordQuestion,
  type SessionChange,
  type SessionStatus,
  type TerminalSize
} from '../shared/session'
import { longestPassword } from '../shared/vault'
import { callsTo, checkText, invalid, nothing, type Call } from './calls'
import type { KeyAccess } from './keyAccess'
import { parseHostList, parseOutput, parsePorts, parseSessionId } from './messages'

const hostKeyAnswers: HostKeyAnswer[] = ['cancel', 'once', 'trust', 'replace']

/**
 * The calls about sessions that the page can make. Each one checks what the page sent, passes it to
 * the engine, and checks the answer.
 */
export class Sessions {
  readonly #call: Call
  readonly #keys: KeyAccess
  /** The sessions that have not ended. */
  readonly #live = new Map<string, SessionStatus>()
  /** Asks the user where the page cannot answer. */
  readonly #confirmHost: (question: PasswordQuestion) => Promise<boolean>
  /** The sessions that wait for that answer. */
  readonly #confirming = new Set<string>()

  constructor(
    connection: () => MessageConnection,
    confirmHost: (question: PasswordQuestion) => Promise<boolean>,
    keys: KeyAccess
  ) {
    this.#call = callsTo(connection)
    this.#keys = keys
    this.#confirmHost = confirmHost
  }

  /** How many shells closing Thirl would end. */
  get shellCount(): number {
    return [...this.#live.values()].filter(({ state }) => state === 'connected').length
  }

  /** Remembers a change that the engine announced. */
  follow({ sessionId, status }: SessionChange): void {
    if (status.state === 'ended') this.#live.delete(sessionId)
    else this.#live.set(sessionId, status)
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

  open(destination: unknown, size: unknown): Promise<Result<string>> {
    const request = { ...checkDestination(destination, this.#keys), ...checkSize(size) }
    return this.#call('session/open', request, (answer) => {
      const id = parseSessionId(answer)
      // The engine can stop before it announces the first change.
      if (!this.#live.has(id)) this.#live.set(id, { state: 'connecting' })
      return id
    })
  }

  answerHostKey(sessionId: unknown, answer: unknown): Promise<Result<void>> {
    if (!hostKeyAnswers.some((known) => known === answer)) throw invalid()
    return this.#call('session/answerHostKey', { sessionId: checkId(sessionId), answer }, nothing)
  }

  /** @param save Whether the user wants to save it, once the host has accepted it. */
  answerPassword(sessionId: unknown, password: unknown, save: unknown): Promise<Result<void>> {
    const request = {
      sessionId: checkId(sessionId),
      password: checkText(password, longestPassword),
      save: checkFlag(save)
    }
    return this.#call('session/answerPassword', request, nothing)
  }

  /** What opens the key file of the session. */
  answerPassphrase(sessionId: unknown, passphrase: unknown): Promise<Result<void>> {
    const request = {
      sessionId: checkId(sessionId),
      passphrase: checkText(passphrase, longestPassword)
    }
    return this.#call('session/answerPassphrase', request, nothing)
  }

  /** The user types the password of the host, instead of unlocking or sending the saved one. */
  skipSavedPassword(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/skipSavedPassword', { sessionId: checkId(sessionId) }, nothing)
  }

  /**
   * The user wants the saved password sent to the host. For a new host that takes an answer that the page cannot give,
   * so that a page that was taken over cannot send the password anywhere. Without it, the session keeps asking.
   */
  useSavedPassword(sessionId: unknown): Promise<Result<void>> {
    return this.#useSavedPassword(checkId(sessionId))
  }

  async #useSavedPassword(sessionId: string): Promise<Result<void>> {
    const status = this.#live.get(sessionId)
    const isNew = status?.state === 'awaitingSavedPassword' && status.question.isOtherHost
    if (isNew) {
      if (this.#confirming.has(sessionId)) return { ok: true, value: undefined }
      this.#confirming.add(sessionId)
      try {
        const isConfirmed = await this.#confirmHost(status.question)
        // The answer is about this question, and not about a later one.
        if (!isConfirmed || this.#live.get(sessionId) !== status) {
          return { ok: true, value: undefined }
        }
      } finally {
        this.#confirming.delete(sessionId)
      }
    }
    return this.#call('session/useSavedPassword', { sessionId, isHostConfirmed: isNew }, nothing)
  }

  /**
   * Saves the password that the user typed in this session for a saved host. Returns the new list of hosts.
   *
   * @param forAll Whether it takes the place of the one that the host refused, for all hosts that use that.
   */
  saveTypedPassword(
    sessionId: unknown,
    hostId: unknown,
    forAll: unknown
  ): Promise<Result<HostList>> {
    const request = {
      sessionId: checkId(sessionId),
      hostId: checkText(hostId, 100),
      forAll: checkFlag(forAll)
    }
    return this.#call('session/saveTypedPassword', request, (answer) =>
      this.#keys.learn(parseHostList(answer))
    )
  }

  /** The user does not want to save it any more. */
  forgetTypedPassword(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/forgetTypedPassword', { sessionId: checkId(sessionId) }, nothing)
  }

  /** @param save Whether the only answer is a password that the user wants to save, likewise. */
  answerQuestions(sessionId: unknown, answers: unknown, save: unknown): Promise<Result<void>> {
    if (!Array.isArray(answers) || answers.length > 32) throw invalid()
    const request = {
      sessionId: checkId(sessionId),
      answers: answers.map((answer) => checkText(answer, 4096)),
      save: checkFlag(save)
    }
    return this.#call('session/answerQuestions', request, nothing)
  }

  write(sessionId: unknown, data: unknown): Promise<Result<void>> {
    return this.#send('session/write', sessionId, data)
  }

  sendBreak(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/sendBreak', { sessionId: checkId(sessionId) }, nothing)
  }

  /** Sends pasted text line by line. Answered once that is over. */
  paste(sessionId: unknown, data: unknown): Promise<Result<void>> {
    return this.#send('session/paste', sessionId, data)
  }

  stopPaste(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/stopPaste', { sessionId: checkId(sessionId) }, nothing)
  }

  setPasteWait(sessionId: unknown, milliseconds: unknown): Promise<Result<void>> {
    if (!isPasteWait(milliseconds)) throw invalid()
    const request = { sessionId: checkId(sessionId), milliseconds }
    return this.#call('session/setPasteWait', request, nothing)
  }

  setControlLine(sessionId: unknown, line: unknown, isOn: unknown): Promise<Result<void>> {
    if (!controlLines.some((known) => known === line)) throw invalid()
    const request = { sessionId: checkId(sessionId), line, isOn: checkFlag(isOn) }
    return this.#call('session/setControlLine', request, nothing)
  }

  #send(method: string, sessionId: unknown, data: unknown): Promise<Result<void>> {
    if (!(data instanceof Uint8Array) || data.length > 1024 * 1024) throw invalid()
    const request = { sessionId: checkId(sessionId), data: Buffer.from(data).toString('base64') }
    return this.#call(method, request, nothing)
  }

  /** The names of the serial ports that this computer has now. */
  listPorts(): Promise<Result<string[]>> {
    return this.#call('serial/listPorts', undefined, parsePorts)
  }

  resize(sessionId: unknown, size: unknown): Promise<Result<void>> {
    const request = { sessionId: checkId(sessionId), ...checkSize(size) }
    return this.#call('session/resize', request, nothing)
  }

  readOutput(sessionId: unknown): Promise<Result<OutputBatch>> {
    return this.#call('session/readOutput', { sessionId: checkId(sessionId) }, parseOutput)
  }

  reconnectNow(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/reconnectNow', { sessionId: checkId(sessionId) }, nothing)
  }

  stopRetrying(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/stopRetrying', { sessionId: checkId(sessionId) }, nothing)
  }

  close(sessionId: unknown): Promise<Result<void>> {
    return this.#call('session/close', { sessionId: checkId(sessionId) }, nothing)
  }
}

function checkId(value: unknown): string {
  return checkText(value, 64)
}

export function checkDestination(value: unknown, keys: KeyAccess): Destination {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !('address' in value)) {
    throw invalid()
  }
  const kind = sessionKinds.find((known) => known === value.kind)
  if (!kind) throw invalid()
  const address = checkText(value.address, 1024)
  if (kind === 'serial') {
    return { kind, address, line: checkLine('line' in value ? value.line : undefined) }
  }
  const fields: Partial<Record<keyof Destination, unknown>> = value
  const { passwordId, keyFile, agent, allowsOlderAlgorithms } = fields
  const allowsOlder = allowsOlderAlgorithms !== undefined && checkFlag(allowsOlderAlgorithms)
  return {
    kind,
    address,
    ...(passwordId !== undefined && { passwordId: checkText(passwordId, 100) }),
    ...(keyFile !== undefined && { keyFile: keys.checkFile(keyFile) }),
    ...(agent !== undefined && { agent: keys.checkAgent(agent) }),
    ...(allowsOlder && kind === 'ssh' && { allowsOlderAlgorithms: true })
  }
}

function checkLine(value: unknown): LineSettings {
  if (typeof value !== 'object' || value === null) throw invalid()
  const {
    baudRate,
    dataBits,
    parity,
    stopBits,
    flowControl,
    dtr,
    rts,
    pasteWaitMilliseconds
  }: Partial<LineSettings> = value
  const knownParity = parities.find((known) => known === parity)
  const knownFlowControl = flowControls.find((known) => known === flowControl)
  if (!isBaudRate(baudRate) || !isCount(dataBits) || !isCount(stopBits)) throw invalid()
  if (!isPasteWait(pasteWaitMilliseconds)) throw invalid()
  if (!knownParity || !knownFlowControl) throw invalid()
  return {
    baudRate,
    dataBits,
    parity: knownParity,
    stopBits,
    flowControl: knownFlowControl,
    dtr: checkFlag(dtr),
    rts: checkFlag(rts),
    pasteWaitMilliseconds
  }
}

function checkFlag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw invalid()
  return value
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

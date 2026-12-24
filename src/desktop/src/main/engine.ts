import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  createMessageConnection,
  ErrorCodes,
  ResponseError,
  StreamMessageReader,
  StreamMessageWriter,
  type MessageConnection
} from 'vscode-jsonrpc/node'
import type { EngineFailure, EngineStatus } from '../shared/engineStatus'

/** Matches Protocol.Version in Thirl.Contracts. */
const PROTOCOL_VERSION = 10
const START_TIMEOUT = 10_000
const STOP_TIMEOUT = 3_000

/** An engine that stops more often than this will stop again, so restarting it helps nobody. */
const MAX_RESTARTS = 3
const RESTART_WINDOW = 10 * 60_000

/** Errors that vscode-jsonrpc makes itself, when the engine has gone. */
const connectionErrors: number[] = [
  ErrorCodes.MessageWriteError,
  ErrorCodes.PendingResponseRejected,
  ErrorCodes.ConnectionInactive
]

export interface EngineOptions {
  path: string
  args?: string[]
  /** Environment variables, on top of those of the app. */
  env?: Record<string, string>
  startTimeout?: number
  stopTimeout?: number
  onStatus: (status: EngineStatus) => void
  /** The engine stopped by itself, and took every session with it. */
  onCrash?: () => void
  /** Gets every message that the engine sends by itself. */
  onNotification?: (method: string, params: unknown) => void
}

class StartError extends Error {
  constructor(
    readonly reason: EngineFailure,
    message: string
  ) {
    super(message)
  }
}

/** Starts the engine, tells the rest of the app how it is doing, and stops it. */
export class Engine {
  readonly #options: EngineOptions
  #status: EngineStatus = { state: 'starting' }
  #child?: ChildProcessWithoutNullStreams
  #connection?: MessageConnection
  #stopping = false
  /** When it was restarted, in the last while. */
  #restarts: number[] = []

  constructor(options: EngineOptions) {
    this.#options = options
  }

  get status(): EngineStatus {
    return this.#status
  }

  /** The connection to the running engine. Read it for each call, because it can change. */
  get connection(): MessageConnection {
    if (!this.#connection) throw new Error('The engine is not running')
    return this.#connection
  }

  /** Never rejects: a failure to start is a status. */
  async start(): Promise<void> {
    const reason = await this.#launch()
    if (reason) this.#setStatus({ state: 'failed', reason })
  }

  /** Returns why it did not start. */
  async #launch(): Promise<EngineFailure | undefined> {
    const { path, args = [], env } = this.#options
    const child = spawn(path, args, {
      stdio: 'pipe',
      shell: false,
      windowsHide: true,
      env: { ...process.env, ...env }
    })
    this.#child = child
    child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk))

    const connection = createMessageConnection(
      new StreamMessageReader(child.stdout),
      new StreamMessageWriter(child.stdin)
    )
    connection.onError(([error]) => console.error('Engine connection error:', error.message))
    connection.onNotification((method, params) => this.#options.onNotification?.(method, params))
    connection.listen()

    try {
      const version = await this.#greet(child, connection)
      this.#connection = connection
      child.once('exit', () => {
        this.#connection = undefined
        connection.dispose()
        this.#options.onCrash?.()
        void this.#recover()
      })
      this.#setStatus({ state: 'running', version })
    } catch (error) {
      connection.dispose()
      child.kill('SIGKILL')
      console.error('The engine did not start:', error instanceof Error ? error.message : error)
      return error instanceof StartError ? error.reason : 'no-answer'
    }
    return undefined
  }

  /** Closes the engine's stdin, which ends it, and kills it if it does not exit in time. */
  async stop(): Promise<void> {
    this.#stopping = true
    const child = this.#child
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    child.stdin.end()
    const timer = setTimeout(() => child.kill('SIGKILL'), this.#options.stopTimeout ?? STOP_TIMEOUT)
    await exited
    clearTimeout(timer)
  }

  /** Starts the engine again after it stopped by itself, a limited number of times. */
  async #recover(): Promise<void> {
    if (this.#stopping) return
    const now = Date.now()
    this.#restarts = this.#restarts.filter((time) => now - time < RESTART_WINDOW)
    if (this.#restarts.length >= MAX_RESTARTS) {
      this.#setStatus({ state: 'failed', reason: 'keeps-stopping' })
      return
    }
    this.#restarts.push(now)
    this.#setStatus({ state: 'starting' })
    if (await this.#launch()) await this.#recover()
  }

  /** Compares protocol versions, and returns the engine's own version. */
  async #greet(
    child: ChildProcessWithoutNullStreams,
    connection: MessageConnection
  ): Promise<string> {
    let timer: NodeJS.Timeout | undefined
    const failed = new Promise<never>((_, reject) => {
      child.once('error', (error) => reject(new StartError('missing', error.message)))
      child.once('exit', (code) => reject(new StartError('stopped', `It exited with code ${code}`)))
      timer = setTimeout(
        () => reject(new StartError('no-answer', 'It did not answer')),
        this.#options.startTimeout ?? START_TIMEOUT
      )
    })
    const hello = connection
      .sendRequest('engine/hello', { protocolVersion: PROTOCOL_VERSION })
      .then(engineVersionFrom, (error: unknown) => {
        // Any engine of the same version answers this call, so a refusal is a mismatch.
        if (error instanceof ResponseError && !connectionErrors.includes(error.code)) {
          throw new StartError('version-mismatch', error.message)
        }
        // The connection closed. The exit or error event says why.
        return failed
      })
    try {
      return await Promise.race([hello, failed])
    } finally {
      clearTimeout(timer)
    }
  }

  #setStatus(status: EngineStatus): void {
    if (this.#stopping) return
    this.#status = status
    this.#options.onStatus(status)
  }
}

function engineVersionFrom(answer: unknown): string {
  if (
    typeof answer === 'object' &&
    answer !== null &&
    'protocolVersion' in answer &&
    'engineVersion' in answer &&
    answer.protocolVersion === PROTOCOL_VERSION &&
    typeof answer.engineVersion === 'string'
  ) {
    return answer.engineVersion
  }
  throw new StartError('version-mismatch', 'Unexpected answer to the handshake')
}

import type { Api } from '../src/preload/index'
import type { EngineStatus } from '../src/shared/engineStatus'
import type { OutputBatch, Result, SessionChange, SessionStatus } from '../src/shared/session'

/** What a test can do to the fake preload API, from inside the page. */
export interface Fake {
  /** The answer to engine.status(). */
  status: EngineStatus
  /** Tells the page that the engine's status changed. */
  changeStatus: (status: EngineStatus) => void
  /** The answer to sessions.open(). */
  opened: Result<string>
  /** The answer to sessions.open() waits for this. */
  beforeOpened: Promise<void>
  /** Tells the page that the session it opened last has changed. */
  changeSession: (status: SessionStatus) => void
  /** Lets the host print, as text or as bytes. */
  print: (output: string | number[]) => void
  /** Ends the output, as when the shell has gone. */
  endOutput: () => void
  /** Every call about sessions, in order, with what the page sent. Bytes become text. */
  calls: unknown[][]
}

declare global {
  interface Window {
    fake: Fake
  }
}

/** Runs in the page before the interface does, so it can use nothing from outside itself. */
export function installFakeApi(): void {
  const statusListeners = new Set<(status: EngineStatus) => void>()
  const changeListeners = new Set<(change: SessionChange) => void>()
  const output: OutputBatch[] = []
  let wakeReader = (): void => {}

  const push = (batch: OutputBatch): void => {
    output.push(batch)
    wakeReader()
  }

  const fake: Fake = {
    status: { state: 'running', version: '1.0' },
    changeStatus: (status) => {
      fake.status = status
      statusListeners.forEach((listener) => listener(status))
    },
    opened: { ok: true, value: 'session-1' },
    beforeOpened: Promise.resolve(),
    changeSession: (status) => {
      const sessionId = fake.opened.ok ? fake.opened.value : ''
      changeListeners.forEach((listener) => listener({ sessionId, status }))
    },
    print: (text) => {
      const data = typeof text === 'string' ? new TextEncoder().encode(text) : new Uint8Array(text)
      push({ data, completed: false })
    },
    endOutput: () => push({ data: new Uint8Array(), completed: true }),
    calls: []
  }

  const record = async (...call: unknown[]): Promise<Result<void>> => {
    fake.calls.push(call)
    return { ok: true, value: undefined }
  }

  const api: Api = {
    engine: {
      status: async () => fake.status,
      onStatus: (callback) => {
        statusListeners.add(callback)
        return () => statusListeners.delete(callback)
      }
    },
    sessions: {
      open: async (address, size) => {
        fake.calls.push(['open', address, size])
        await fake.beforeOpened
        return fake.opened
      },
      answerHostKey: (id, answer) => record('answerHostKey', id, answer),
      answerPassword: (id, password) => record('answerPassword', id, password),
      answerQuestions: (id, answers) => record('answerQuestions', id, answers),
      write: (id, data) => record('write', id, new TextDecoder().decode(data)),
      resize: (id, size) => record('resize', id, size),
      readOutput: async () => {
        while (output.length === 0) {
          await new Promise<void>((resolve) => (wakeReader = resolve))
        }
        return { ok: true, value: output.shift()! }
      },
      close: (id) => record('close', id),
      onChange: (callback) => {
        changeListeners.add(callback)
        return () => changeListeners.delete(callback)
      }
    }
  }

  window.fake = fake
  window.api = api
}

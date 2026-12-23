import { errorCodes } from '../../../shared/result'
import type {
  ControlLine,
  Destination,
  HostKeyAnswer,
  PasteProgress,
  SessionStatus
} from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { sessionChanges } from './sessionChanges'
import type { OpenFailure, SessionView } from './sessionView'

/** The most input to send at once, in bytes. */
const maxWrite = 256 * 1024

/** The session that the engine has for us. */
interface Current {
  id: string
  ended: boolean
  /** It had a shell. After a drop, it gets another one. */
  hadShell: boolean
  /** How many of its shells still have output that is not on the screen. */
  printing: number
  /** Completes when the last shell so far is on the screen to its end. */
  printed: Promise<void>
  /** Set while the terminal is connected to the shell. */
  stopTyping?: () => void
}

/** Runs the sessions of one pane, one after another, in its terminal. Tells the interface how it goes. */
export class SessionRunner {
  readonly #screen: Screen
  readonly #onView: (view: SessionView) => void
  readonly #onPaste: (progress: PasteProgress | undefined) => void
  #destination: Destination = { kind: 'ssh', address: '' }
  #step = 0
  /** Set from the first shell until the terminal is cleared. */
  #hasOutput = false
  #opening = false
  /** Set when the user cancels before the engine has said which session it opened. */
  #endOnceOpen = false
  #current?: Current

  /** @param onPaste Gets how far a paste is, and undefined once it is over. */
  constructor(
    screen: Screen,
    onView: (view: SessionView) => void,
    onPaste: (progress: PasteProgress | undefined) => void
  ) {
    this.#screen = screen
    this.#onView = onView
    this.#onPaste = onPaste
  }

  /** Opens a session in an empty terminal. */
  async open(destination: Destination): Promise<void> {
    await this.#open(destination, true)
  }

  /** Opens a new session with the last destination, below what the last one printed. */
  async reconnect(): Promise<void> {
    await this.#open(this.#destination, false)
  }

  async #open(wanted: Destination, clear: boolean): Promise<void> {
    if (this.#opening || (this.#current && !this.#current.ended)) return
    const destination = { ...wanted, address: wanted.address.trim() }
    // The last session can still be drawing its output.
    if (this.#current) this.#release(this.#current)
    this.#opening = true
    this.#endOnceOpen = false
    this.#destination = destination
    if (clear) {
      this.#screen.clear()
      this.#hasOutput = false
    }
    this.#show({ state: 'connecting' })

    const result = await sessionChanges.open(destination, this.#screen.size, (id) => {
      const session: Current = {
        id,
        ended: false,
        hadShell: false,
        printing: 0,
        printed: Promise.resolve()
      }
      this.#current = session
      return {
        onStatus: (status) => this.#onStatus(session, status),
        onPaste: this.#onPaste
      }
    })
    this.#opening = false
    if (!result.ok) {
      const openFailure = openFailureOf(result.code)
      this.#onView({ ...destination, openFailure, hasOutput: this.#hasOutput, step: ++this.#step })
      return
    }
    if (this.#endOnceOpen) await this.end()
  }

  /** Opens the last address again, for a user that it did not name. */
  async openAs(username: string): Promise<void> {
    const address = `${username.trim()}@${this.#destination.address}`
    await this.open({ kind: 'ssh', address })
  }

  async answerHostKey(answer: HostKeyAnswer): Promise<void> {
    if (this.#current) await window.api.sessions.answerHostKey(this.#current.id, answer)
  }

  async answerPassword(password: string): Promise<void> {
    if (this.#current) await window.api.sessions.answerPassword(this.#current.id, password)
  }

  async answerQuestions(answers: string[]): Promise<void> {
    if (this.#current) await window.api.sessions.answerQuestions(this.#current.id, answers)
  }

  /** Returns whether it was sent. It is refused when the session has just dropped or ended. */
  async sendBreak(): Promise<boolean> {
    return !!this.#current && (await window.api.sessions.sendBreak(this.#current.id)).ok
  }

  /** Returns whether the port took it. */
  async setControlLine(line: ControlLine, isOn: boolean): Promise<boolean> {
    const { sessions } = window.api
    return !!this.#current && (await sessions.setControlLine(this.#current.id, line, isOn)).ok
  }

  async stopPaste(): Promise<void> {
    if (this.#current) await window.api.sessions.stopPaste(this.#current.id)
  }

  /** Changes the wait after each pasted line, for this session and when it is opened again. */
  async setPasteWait(pasteWaitMilliseconds: number): Promise<void> {
    const { line } = this.#destination
    if (!line || !this.#current) return
    this.#destination = { ...this.#destination, line: { ...line, pasteWaitMilliseconds } }
    await window.api.sessions.setPasteWait(this.#current.id, pasteWaitMilliseconds)
  }

  // Both are refused only when the session has just moved on, and then the engine reports that.

  /** Connects a session that dropped, without waiting any longer. */
  async reconnectNow(): Promise<void> {
    if (this.#current) await window.api.sessions.reconnectNow(this.#current.id)
  }

  /** Ends a session that dropped. The engine then reports the end. */
  async stopRetrying(): Promise<void> {
    if (this.#current) await window.api.sessions.stopRetrying(this.#current.id)
  }

  /** Ends the session, whatever it is doing. The engine then reports the end. */
  async end(): Promise<void> {
    this.#endOnceOpen = this.#opening
    if (this.#current) await window.api.sessions.close(this.#current.id)
  }

  async dispose(): Promise<void> {
    this.#endOnceOpen = this.#opening
    if (this.#current) this.#release(this.#current)
  }

  #onStatus(session: Current, status: SessionStatus): void {
    const { hadShell } = session
    if (status.state === 'connected') this.#attach(session)
    if (status.state === 'ended') {
      session.ended = true
      // With a shell, the session is released once all its output is on screen.
      if (session.printing === 0) this.#release(session)
    }
    this.#show(status, hadShell)
  }

  /** Connects the terminal to the shell. */
  #attach(session: Current): void {
    const print = (): Promise<void> => this.#print(session)
    const isFirst = session.printing === 0
    session.hadShell = true
    session.printing++
    // The new shell comes below the old output, so that has to be on the screen first. Or have failed.
    session.printed = isFirst ? print() : session.printed.then(print, print)
  }

  /** Lets the user type in the shell. */
  #startTyping(session: Current): void {
    // Both are refused only when the shell has just ended, and then the engine reports that.
    const { write, paste, resize } = window.api.sessions
    const isSerial = this.#destination.kind === 'serial'
    const stopInput = this.#screen.onInput((input, isPaste) => {
      const isPaced = isSerial && isPaste
      const send = isPaced ? paste : write
      // In pieces, because the engine refuses a message that is too long.
      for (let start = 0; start < input.length;) {
        const end = isPaced ? endOfLines(input, start) : start + maxWrite
        void send(session.id, input.subarray(start, end))
        start = end
      }
    })
    const stopResize = this.#screen.onResize((size) => void resize(session.id, size))
    session.stopTyping = () => {
      stopInput()
      stopResize()
    }
    // The window can have changed since the session was opened.
    void resize(session.id, this.#screen.size)
  }

  /**
   * Asks for more output only when the terminal handles the last. So the engine's buffer fills when the
   * terminal cannot keep up, and the host has to wait.
   */
  async #print(session: Current): Promise<void> {
    // Not when it was replaced while the old output was drawn.
    if (this.#current !== session) return
    this.#startTyping(session)
    if (this.#hasOutput) await this.#screen.goBelow()
    this.#hasOutput = true
    let batch = await window.api.sessions.readOutput(session.id)
    while (batch.ok && !batch.value.completed && this.#current === session) {
      // One batch ahead, so that the terminal does not wait for the next one.
      const next = window.api.sessions.readOutput(session.id)
      await this.#screen.print(batch.value.data)
      batch = await next
    }
    session.stopTyping?.()
    session.stopTyping = undefined
    // The next session can have the terminal by now.
    if (this.#current === session) this.#screen.release()
    session.printing--
    // The output can end before the engine says why the session did.
    if (session.ended && session.printing === 0) this.#release(session)
  }

  /** Lets the engine forget a session that has ended. */
  #release(session: Current): void {
    if (this.#current !== session) return
    this.#current = undefined
    sessionChanges.forget(session.id)
    session.stopTyping?.()
    void window.api.sessions.close(session.id)
  }

  #show(status: SessionStatus, hadShell = false): void {
    this.#onView({
      ...this.#destination,
      status,
      hadShell,
      hasOutput: this.#hasOutput,
      step: ++this.#step
    })
  }
}

/** Where to cut a paste, so that no line and no mark at its end is in two pieces. */
function endOfLines(input: Uint8Array, start: number): number {
  const longest = start + maxWrite
  if (input.length <= longest) return input.length
  // The terminal pastes every end of a line as a carriage return.
  const end = input.lastIndexOf(0x0d, longest - 1) + 1
  return end > start ? end : longest
}

function openFailureOf(code: number): OpenFailure {
  switch (code) {
    case errorCodes.invalidHost:
      return 'invalidHost'
    case errorCodes.invalidPort:
      return 'invalidPort'
    case errorCodes.invalidUsername:
      return 'invalidUsername'
    case errorCodes.missingUsername:
      return 'missingUsername'
    case errorCodes.unexpectedUsername:
      return 'unexpectedUsername'
    case errorCodes.invalidSerialPort:
      return 'invalidSerialPort'
    default:
      return 'unavailable'
  }
}

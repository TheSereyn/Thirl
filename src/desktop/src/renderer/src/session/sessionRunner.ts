import type { HostList } from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'
import type {
  ControlLine,
  HostKeyAnswer,
  PasteProgress,
  SessionStatus
} from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { sessionChanges } from './sessionChanges'
import {
  destinationOf,
  openFailureOf,
  type SessionView,
  type LinkedDestination
} from './sessionView'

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

/** Runs the sessions of one tab, one after another, in its terminal. Tells the interface how it goes. */
export class SessionRunner {
  readonly #screen: Screen
  readonly #onView: (view: SessionView) => void
  readonly #onPaste: (progress: PasteProgress | undefined) => void
  #destination: LinkedDestination = { kind: 'ssh', address: '' }
  #step = 0
  /** Set from the first shell until the terminal is cleared. */
  #hasOutput = false
  #opening = false
  /** Completes when the last call to open a session is over. */
  #opened: Promise<void> = Promise.resolve()
  /** What to open once that is over. */
  #next?: LinkedDestination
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
  async open(destination: LinkedDestination): Promise<void> {
    await this.#open(destination, { clear: true })
  }

  /** Opens a new session with the last destination, below what the last one printed. */
  async reconnect(): Promise<void> {
    await this.#open(this.#destination)
  }

  /** Ends the session that is there, if any, and then opens one below what it printed. */
  async replace(destination: LinkedDestination): Promise<void> {
    this.#next = destination
    // Before that, nobody knows which session to end.
    if (this.#opening) await this.#opened
    // The user can have wanted something else in the meantime, or ended it.
    if (this.#next !== destination) return
    this.#next = undefined
    await this.#open(destination, { replace: true })
  }

  async #open(wanted: LinkedDestination, { clear = false, replace = false } = {}): Promise<void> {
    const isBusy = this.#current && !this.#current.ended
    if (this.#opening || (isBusy && !replace)) return
    this.#opening = true
    this.#opened = this.#start(wanted, clear)
    await this.#opened
  }

  async #start(wanted: LinkedDestination, clear: boolean): Promise<void> {
    const destination = { ...wanted, address: wanted.address.trim() }
    // The last session can still be drawing its output.
    const closing = this.#current && this.#release(this.#current)
    this.#endOnceOpen = false
    this.#destination = destination
    if (clear) {
      this.#screen.clear()
      this.#hasOutput = false
    }
    this.#show({ state: 'connecting' })
    // It can hold the serial port that the next one needs.
    await closing?.catch((error) => console.error('The last session was not closed:', error))

    const result = await sessionChanges.open(
      destinationOf(destination),
      this.#screen.size,
      (id) => {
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
      }
    )
    this.#opening = false
    if (!result.ok) {
      const openFailure = openFailureOf(result.code)
      this.#onView({ ...destination, openFailure, hasOutput: this.#hasOutput, step: ++this.#step })
      return
    }
    if (this.#endOnceOpen) await this.end()
  }

  /** Makes the session that of a saved host, also when it connects again. */
  link(host: LinkedDestination['host']): void {
    this.#destination = { ...this.#destination, host }
  }

  /** Signs in with another saved password, or with none, from the next session on. */
  setPasswordId(passwordId: string | undefined): void {
    this.#destination = { ...this.#destination, passwordId }
  }

  /** Opens the last address again, for a user that it did not name. */
  async openAs(username: string): Promise<void> {
    const address = `${username.trim()}@${this.#destination.address}`
    await this.open({ ...this.#destination, address })
  }

  async answerHostKey(answer: HostKeyAnswer): Promise<void> {
    if (this.#current) await window.api.sessions.answerHostKey(this.#current.id, answer)
  }

  async answerPassword(password: string, save: boolean): Promise<void> {
    if (this.#current) await window.api.sessions.answerPassword(this.#current.id, password, save)
  }

  async answerPassphrase(passphrase: string): Promise<void> {
    if (this.#current) await window.api.sessions.answerPassphrase(this.#current.id, passphrase)
  }

  /** Saves the password that the user typed for a saved host, or for all that use the refused one. */
  async saveTypedPassword(hostId: string, forAll: boolean): Promise<Result<HostList>> {
    if (!this.#current) return { ok: false, code: errorCodes.unknownSession }
    return window.api.sessions.saveTypedPassword(this.#current.id, hostId, forAll)
  }

  async forgetTypedPassword(): Promise<void> {
    if (this.#current) await window.api.sessions.forgetTypedPassword(this.#current.id)
  }

  async skipSavedPassword(): Promise<void> {
    if (this.#current) await window.api.sessions.skipSavedPassword(this.#current.id)
  }

  async useSavedPassword(): Promise<void> {
    if (this.#current) await window.api.sessions.useSavedPassword(this.#current.id)
  }

  async answerQuestions(answers: string[], save: boolean): Promise<void> {
    if (this.#current) await window.api.sessions.answerQuestions(this.#current.id, answers, save)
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
    if (!line) return
    this.#destination = { ...this.#destination, line: { ...line, pasteWaitMilliseconds } }
    if (this.#current)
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
    this.#next = undefined
    this.#endOnceOpen = this.#opening
    if (this.#current) await window.api.sessions.close(this.#current.id)
  }

  async dispose(): Promise<void> {
    this.#next = undefined
    this.#endOnceOpen = this.#opening
    if (this.#current) await this.#release(this.#current)
  }

  #onStatus(session: Current, status: SessionStatus): void {
    const { hadShell } = session
    if (status.state === 'connected') this.#attach(session)
    if (status.state === 'ended') {
      session.ended = true
      // With a shell, the session is released once all its output is on screen.
      if (session.printing === 0) void this.#release(session)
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
    if (session.ended && session.printing === 0) void this.#release(session)
  }

  /** Lets the engine forget a session, which ends when it has not. */
  async #release(session: Current): Promise<void> {
    if (this.#current !== session) return
    this.#current = undefined
    sessionChanges.forget(session.id)
    session.stopTyping?.()
    // What still runs there cannot give the screen back.
    if (!session.ended && session.hadShell) this.#screen.release()
    await window.api.sessions.close(session.id)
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

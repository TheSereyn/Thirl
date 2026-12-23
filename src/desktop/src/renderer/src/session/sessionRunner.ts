import {
  errorCodes,
  type HostKeyAnswer,
  type SessionChange,
  type SessionStatus
} from '../../../shared/session'
import type { Screen } from '../terminal/screen'

/** The most input to send at once, in bytes. */
const maxWrite = 256 * 1024

export type OpenFailure =
  'invalidHost' | 'invalidPort' | 'invalidUsername' | 'missingUsername' | 'unavailable'

/** What the interface shows about the session. */
export interface SessionView {
  /** The last address the user connected to. */
  address: string
  /** Where the session with it is, or how it ended. */
  status?: SessionStatus
  /** Counts the changes of status, to tell a question from the same one asked again. */
  step?: number
  /** The terminal still shows what the last session printed, so it can go on there. */
  hasOutput?: boolean
  /** Why the last address did not lead to a session. */
  openFailure?: OpenFailure
}

/** The session that the engine has for us. */
interface Current {
  id: string
  ended: boolean
  /** Set while the terminal is connected to the shell. */
  stopTyping?: () => void
}

/** Runs one session at a time in a terminal, and tells the interface how it goes. */
export class SessionRunner {
  readonly #screen: Screen
  readonly #onView: (view: SessionView) => void
  readonly #stopChanges: () => void
  /** Changes that arrived before the answer that tells us the id of their session. */
  readonly #early = new Map<string, SessionStatus>()
  #address = ''
  #step = 0
  /** Set from the first shell until the terminal is cleared. */
  #hasOutput = false
  #opening = false
  /** Set when the user cancels before the engine has said which session it opened. */
  #endOnceOpen = false
  #current?: Current

  constructor(screen: Screen, onView: (view: SessionView) => void) {
    this.#screen = screen
    this.#onView = onView
    this.#stopChanges = window.api.sessions.onChange((change) => this.#onChange(change))
  }

  /** Opens a session in an empty terminal. */
  async open(address: string): Promise<void> {
    await this.#open(address, true)
  }

  /** Opens a new session with the last address, below what the last one printed. */
  async reconnect(): Promise<void> {
    await this.#open(this.#address, false)
  }

  async #open(address: string, clear: boolean): Promise<void> {
    if (this.#opening || (this.#current && !this.#current.ended)) return
    address = address.trim()
    // The last session can still be drawing its output.
    if (this.#current) this.#release(this.#current)
    this.#opening = true
    this.#endOnceOpen = false
    this.#address = address
    if (clear) {
      this.#screen.clear()
      this.#hasOutput = false
    }
    this.#show({ state: 'connecting' })

    const result = await window.api.sessions.open(address, this.#screen.size)
    this.#opening = false
    if (!result.ok) {
      const openFailure = openFailureOf(result.code)
      this.#onView({ address, openFailure, hasOutput: this.#hasOutput, step: ++this.#step })
      return
    }
    this.#current = { id: result.value, ended: false }
    const early = this.#early.get(result.value)
    this.#early.clear()
    if (early) this.#onStatus(this.#current, early)
    if (this.#endOnceOpen) await this.end()
  }

  /** Opens the last address again, for a user that it did not name. */
  async openAs(username: string): Promise<void> {
    await this.open(`${username.trim()}@${this.#address}`)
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

  /** Ends the session, whatever it is doing. The engine then reports the end. */
  async end(): Promise<void> {
    this.#endOnceOpen = this.#opening
    if (this.#current) await window.api.sessions.close(this.#current.id)
  }

  async dispose(): Promise<void> {
    this.#stopChanges()
    this.#current?.stopTyping?.()
    await this.end()
  }

  #onChange({ sessionId, status }: SessionChange): void {
    if (sessionId === this.#current?.id) this.#onStatus(this.#current, status)
    else if (this.#opening) this.#early.set(sessionId, status)
  }

  #onStatus(session: Current, status: SessionStatus): void {
    if (status.state === 'connected') this.#attach(session)
    if (status.state === 'ended') {
      session.ended = true
      // With a shell, the session is released once all its output is on screen.
      if (!session.stopTyping) this.#release(session)
    }
    this.#show(status)
  }

  /** Connects the terminal to the shell. */
  #attach(session: Current): void {
    // Both are refused only when the shell has just ended, and then the engine reports that.
    const { write, resize } = window.api.sessions
    const stopInput = this.#screen.onInput((input) => {
      // In pieces, because the engine refuses a message that is too long.
      for (let start = 0; start < input.length; start += maxWrite) {
        void write(session.id, input.subarray(start, start + maxWrite))
      }
    })
    const stopResize = this.#screen.onResize((size) => void resize(session.id, size))
    session.stopTyping = () => {
      stopInput()
      stopResize()
    }
    // The window can have changed since the session was opened.
    void resize(session.id, this.#screen.size)
    void this.#print(session)
  }

  /**
   * Asks for more output only when the terminal has handled the last. So the engine's buffer fills
   * when the terminal cannot keep up, and the host has to wait.
   */
  async #print(session: Current): Promise<void> {
    if (this.#hasOutput) await this.#screen.goBelow()
    this.#hasOutput = true
    while (this.#current === session) {
      const batch = await window.api.sessions.readOutput(session.id)
      if (!batch.ok || batch.value.completed || this.#current !== session) break
      await this.#screen.print(batch.value.data)
    }
    session.stopTyping?.()
    session.stopTyping = undefined
    // The next session can have the terminal by now.
    if (this.#current === session) this.#screen.release()
    // The output can end before the engine says why the session did.
    if (session.ended) this.#release(session)
  }

  /** Lets the engine forget a session that has ended. */
  #release(session: Current): void {
    if (this.#current !== session) return
    this.#current = undefined
    session.stopTyping?.()
    void window.api.sessions.close(session.id)
  }

  #show(status: SessionStatus): void {
    this.#onView({
      address: this.#address,
      status,
      hasOutput: this.#hasOutput,
      step: ++this.#step
    })
  }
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
    default:
      return 'unavailable'
  }
}

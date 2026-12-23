import type { Result } from '../../../shared/result'
import type {
  Destination,
  PasteProgress,
  SessionStatus,
  TerminalSize
} from '../../../shared/session'

interface Follower {
  onStatus: (status: SessionStatus) => void
  /** Gets how far a paste is, and undefined once it is over. */
  onPaste: (progress: PasteProgress | undefined) => void
}

/** Opens sessions, and brings every change that the engine announces to the one who opened its session. */
class SessionChanges {
  readonly #followers = new Map<string, Follower>()
  /** Changes that arrived before the answer that tells us the id of their session. */
  readonly #early = new Map<string, SessionStatus[]>()
  #opening = 0

  constructor() {
    // Once for all sessions, and for as long as the page lives.
    window.api.sessions.onChange(({ sessionId, status }) => {
      const follower = this.#followers.get(sessionId)
      if (follower) follower.onStatus(status)
      else if (this.#opening > 0) {
        this.#early.set(sessionId, [...(this.#early.get(sessionId) ?? []), status])
      }
    })
    // The user cannot paste before the session is connected, so none is early.
    window.api.sessions.onPaste(({ sessionId, progress }) =>
      this.#followers.get(sessionId)?.onPaste(progress)
    )
  }

  /** @param follow Gets the id of the session once it is open, and returns what gets its changes. */
  async open(
    destination: Destination,
    size: TerminalSize,
    follow: (id: string) => Follower
  ): Promise<Result<string>> {
    this.#opening++
    try {
      const result = await window.api.sessions.open(destination, size)
      if (result.ok) {
        const follower = follow(result.value)
        this.#followers.set(result.value, follower)
        this.#early.get(result.value)?.forEach(follower.onStatus)
      }
      return result
    } finally {
      this.#opening--
      if (this.#opening === 0) this.#early.clear()
    }
  }

  /** Nobody is interested in this session any more. */
  forget(id: string): void {
    this.#followers.delete(id)
  }
}

export const sessionChanges = new SessionChanges()

import type { Result } from '../../../shared/result'
import type { SessionStatus, Destination, TerminalSize } from '../../../shared/session'

type Follower = (status: SessionStatus) => void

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
      if (follower) follower(status)
      else if (this.#opening > 0) {
        this.#early.set(sessionId, [...(this.#early.get(sessionId) ?? []), status])
      }
    })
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
        this.#early.get(result.value)?.forEach(follower)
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

import type { SessionStatus } from '../../../shared/session'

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

/** How far a session is, as far as its tab is concerned. */
export type Progress = 'notConnected' | 'connecting' | 'needsUser' | 'connected' | 'ended'

export function progressOf({ status, openFailure }: SessionView): Progress {
  if (!status) return openFailure === 'missingUsername' ? 'needsUser' : 'notConnected'
  switch (status.state) {
    case 'awaitingHostKey':
    case 'hostKeyChanged':
    case 'awaitingPassword':
    case 'awaitingAnswers':
      return 'needsUser'
    default:
      return status.state
  }
}

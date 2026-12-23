import { useCallback, useRef } from 'react'
import type { HostKeyAnswer } from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { SessionRunner } from './sessionRunner'
import type { SessionView } from './sessionView'

interface SessionControl {
  /** Gives the session its terminal, or takes it away. */
  attach: (screen: Screen | null) => void
  open: (address: string) => void
  /** Opens a new session with the last address, below the old output. */
  reconnect: () => void
  /** Opens the last address again, for a user that it did not name. */
  openAs: (username: string) => void
  /** Goes back to the address, without opening a session. */
  backToAddress: () => void
  answerHostKey: (answer: HostKeyAnswer) => void
  answerPassword: (password: string) => void
  answerQuestions: (answers: string[]) => void
  /** Connects a session that dropped, without waiting any longer. */
  reconnectNow: () => void
  stopRetrying: () => void
  end: () => void
}

/** @param onView Gets what the pane has to show, made from what it showed last. */
export function useSession(
  onView: (change: (last: SessionView) => SessionView) => void
): SessionControl {
  const runner = useRef<SessionRunner>(null)

  const run = useCallback(
    (action: (runner: SessionRunner) => Promise<void>): void => {
      if (!runner.current) return
      action(runner.current).catch((error) => {
        console.error('The session could not be reached:', error)
        onView((last) => ({ ...last, status: undefined, openFailure: 'unavailable' }))
      })
    },
    [onView]
  )

  const attach = useCallback(
    (screen: Screen | null) => {
      run((current) => current.dispose())
      runner.current = screen && new SessionRunner(screen, (view) => onView(() => view))
    },
    [run, onView]
  )

  return {
    attach,
    open: (address) => run((current) => current.open(address)),
    reconnect: () => run((current) => current.reconnect()),
    openAs: (username) => run((current) => current.openAs(username)),
    backToAddress: () => onView(({ address }) => ({ address })),
    answerHostKey: (answer) => run((current) => current.answerHostKey(answer)),
    answerPassword: (password) => run((current) => current.answerPassword(password)),
    answerQuestions: (answers) => run((current) => current.answerQuestions(answers)),
    reconnectNow: () => run((current) => current.reconnectNow()),
    stopRetrying: () => run((current) => current.stopRetrying()),
    end: () => run((current) => current.end())
  }
}

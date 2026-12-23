import { useCallback, useRef, useState } from 'react'
import type { HostKeyAnswer } from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { SessionRunner, type SessionView } from './sessionRunner'

interface SessionControl extends SessionView {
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
  end: () => void
}

export function useSession(): SessionControl {
  const runner = useRef<SessionRunner>(null)
  const [view, setView] = useState<SessionView>({ address: '' })

  const run = useCallback((action: (runner: SessionRunner) => Promise<void>): void => {
    if (!runner.current) return
    action(runner.current).catch((error) => {
      console.error('The session could not be reached:', error)
      setView((last) => ({ ...last, status: undefined, openFailure: 'unavailable' }))
    })
  }, [])

  const attach = useCallback(
    (screen: Screen | null) => {
      run((current) => current.dispose())
      runner.current = screen && new SessionRunner(screen, setView)
    },
    [run]
  )

  return {
    ...view,
    attach,
    open: (address) => run((current) => current.open(address)),
    reconnect: () => run((current) => current.reconnect()),
    openAs: (username) => run((current) => current.openAs(username)),
    backToAddress: () => setView(({ address }) => ({ address })),
    answerHostKey: (answer) => run((current) => current.answerHostKey(answer)),
    answerPassword: (password) => run((current) => current.answerPassword(password)),
    answerQuestions: (answers) => run((current) => current.answerQuestions(answers)),
    end: () => run((current) => current.end())
  }
}

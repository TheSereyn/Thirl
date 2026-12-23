import { useCallback, useRef, useState } from 'react'
import type { HostKeyAnswer } from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { SessionRunner, type SessionView } from './sessionRunner'

interface SessionControl extends SessionView {
  /** Gives the session its terminal, or takes it away. */
  attach: (screen: Screen | null) => void
  open: (address: string) => void
  answerHostKey: (answer: HostKeyAnswer) => void
  answerPassword: (password: string) => void
  end: () => void
}

export function useSession(): SessionControl {
  const runner = useRef<SessionRunner>(null)
  const [view, setView] = useState<SessionView>({ address: '' })

  const run = useCallback((action: (runner: SessionRunner) => Promise<void>): void => {
    if (!runner.current) return
    action(runner.current).catch((error) => {
      console.error('The session could not be reached:', error)
      setView(({ address }) => ({ address, openFailure: 'unavailable' }))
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
    answerHostKey: (answer) => run((current) => current.answerHostKey(answer)),
    answerPassword: (password) => run((current) => current.answerPassword(password)),
    end: () => run((current) => current.end())
  }
}

import { useCallback, useRef } from 'react'
import type { ControlLine, Destination, HostKeyAnswer } from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { SessionRunner } from './sessionRunner'
import { destinationOf, type SessionView } from './sessionView'

interface SessionControl {
  /** Gives the session its terminal, or takes it away. */
  attach: (screen: Screen | null) => void
  open: (destination: Destination) => void
  /** Opens a new session with the last destination, below the old output. */
  reconnect: () => void
  /** Opens the last address again, for a user that it did not name. */
  openAs: (username: string) => void
  /** Goes back to the address, without opening a session. */
  backToAddress: () => void
  answerHostKey: (answer: HostKeyAnswer) => void
  answerPassword: (password: string) => void
  answerQuestions: (answers: string[]) => void
  /** Interrupts a device. Calls back once the break was sent. */
  sendBreak: (onSent: () => void) => void
  /** Switches a control line of a serial port. The view then shows it. Tells whether the port took it. */
  setControlLine: (line: ControlLine, isOn: boolean, onDone: (ok: boolean) => void) => void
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
    open: (destination) => run((current) => current.open(destination)),
    reconnect: () => run((current) => current.reconnect()),
    openAs: (username) => run((current) => current.openAs(username)),
    backToAddress: () => onView(destinationOf),
    answerHostKey: (answer) => run((current) => current.answerHostKey(answer)),
    answerPassword: (password) => run((current) => current.answerPassword(password)),
    answerQuestions: (answers) => run((current) => current.answerQuestions(answers)),
    sendBreak: (onSent) =>
      run(async (current) => {
        if (await current.sendBreak()) onSent()
      }),
    setControlLine: (line, isOn, onDone) =>
      run(async (current) => {
        const isDone = await current.setControlLine(line, isOn)
        onDone(isDone)
        if (!isDone) return
        onView((last) => {
          const { status } = last
          if (status?.state !== 'connected' || !status.controlLines) return last
          const controlLines = { ...status.controlLines, [line]: isOn }
          return { ...last, status: { ...status, controlLines } }
        })
      }),
    reconnectNow: () => run((current) => current.reconnectNow()),
    stopRetrying: () => run((current) => current.stopRetrying()),
    end: () => run((current) => current.end())
  }
}

import { useCallback, useRef } from 'react'
import type { HostList } from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'
import type { ControlLine, HostKeyAnswer, PasteProgress } from '../../../shared/session'
import type { Screen } from '../terminal/screen'
import { SessionRunner } from './sessionRunner'
import { destinationOf, type SessionView, type LinkedDestination } from './sessionView'
import { countLines, describePasteEnd } from './words'

export interface SessionControl {
  /** Gives the session its terminal, or takes it away. */
  attach: (screen: Screen | null) => void
  open: (destination: LinkedDestination) => void
  /** Opens a new session with the last destination, below the old output. */
  reconnect: () => void
  /** Ends the session that is there, if any, and opens another in its place, below the old output. */
  replace: (destination: LinkedDestination) => void
  /** Makes the session that of a saved host. */
  link: (host: LinkedDestination['host']) => void
  /** Signs in with another saved password, or with none, from the next session on. */
  setPasswordId: (passwordId: string | undefined) => void
  /** Opens the last address again, for a user that it did not name. */
  openAs: (username: string) => void
  /** Goes back to the address, without opening a session. */
  backToAddress: () => void
  answerHostKey: (answer: HostKeyAnswer) => void
  /** @param save Whether to save it once the host has accepted it. */
  answerPassword: (password: string, save: boolean) => void
  /** Opens the key file of the session. */
  answerPassphrase: (passphrase: string) => void
  /** Saves that password for a saved host, or in the place of the refused one for all hosts that use that. */
  saveTypedPassword: (hostId: string, forAll: boolean) => Promise<Result<HostList>>
  /** The user does not want to save it any more. */
  forgetTypedPassword: () => void
  /** The user types the password of the host, instead of unlocking or sending the saved one. */
  skipSavedPassword: () => void
  /** The user wants the saved password sent to the host. */
  useSavedPassword: () => void
  /** @param save Whether to save the only answer, which is a password, likewise. */
  answerQuestions: (answers: string[], save: boolean) => void
  /** Interrupts a device. Calls back once the break was sent. */
  sendBreak: (onSent: () => void) => void
  /** Switches a control line of a serial port. The view then shows it. Tells whether the port took it. */
  setControlLine: (line: ControlLine, isOn: boolean, onDone: (ok: boolean) => void) => void
  stopPaste: () => void
  /** Changes the wait after each line pasted into a serial port. */
  setPasteWait: (milliseconds: number) => void
  /** Connects a session that dropped, without waiting any longer. */
  reconnectNow: () => void
  stopRetrying: () => void
  end: () => void
}

/**
 * @param onView Gets what the tab has to show, made from what it showed last.
 * @param say Tells a screen reader something.
 */
export function useSession(
  onView: (change: (last: SessionView) => SessionView) => void,
  say: (text: string) => void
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
      let last: PasteProgress | undefined
      const onPaste = (progress: PasteProgress | undefined): void => {
        if (progress && !last) say(`Pasting ${countLines(progress.lines)}.`)
        if (!progress && last) say(describePasteEnd(last))
        last = progress
        onView((view) => ({ ...view, paste: progress }))
      }
      const onStatus = (view: SessionView): void => {
        // It takes the paste with it, also when nobody is left to tell of the end.
        last = undefined
        onView(() => view)
      }
      runner.current = screen && new SessionRunner(screen, onStatus, onPaste)
    },
    [run, onView, say]
  )

  const link = useCallback(
    (host: LinkedDestination['host']) => {
      runner.current?.link(host)
      onView((last) => ({ ...last, host }))
    },
    [onView]
  )

  const setPasswordId = useCallback(
    (passwordId: string | undefined) => {
      runner.current?.setPasswordId(passwordId)
      onView((last) => ({ ...last, passwordId }))
    },
    [onView]
  )

  return {
    attach,
    link,
    setPasswordId,
    open: (destination) => run((current) => current.open(destination)),
    reconnect: () => run((current) => current.reconnect()),
    replace: (destination) => run((current) => current.replace(destination)),
    openAs: (username) => run((current) => current.openAs(username)),
    backToAddress: () => onView(({ host, ...last }) => ({ ...destinationOf(last), host })),
    answerHostKey: (answer) => run((current) => current.answerHostKey(answer)),
    answerPassword: (password, save) => run((current) => current.answerPassword(password, save)),
    answerPassphrase: (passphrase) => run((current) => current.answerPassphrase(passphrase)),
    saveTypedPassword: async (hostId, forAll) =>
      runner.current?.saveTypedPassword(hostId, forAll) ?? {
        ok: false,
        code: errorCodes.unknownSession
      },
    forgetTypedPassword: () => run((current) => current.forgetTypedPassword()),
    skipSavedPassword: () => run((current) => current.skipSavedPassword()),
    useSavedPassword: () => run((current) => current.useSavedPassword()),
    answerQuestions: (answers, save) => run((current) => current.answerQuestions(answers, save)),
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
    stopPaste: () => run((current) => current.stopPaste()),
    setPasteWait: (pasteWaitMilliseconds) => {
      onView((last) => ({ ...last, line: last.line && { ...last.line, pasteWaitMilliseconds } }))
      run((current) => current.setPasteWait(pasteWaitMilliseconds))
    },
    reconnectNow: () => run((current) => current.reconnectNow()),
    stopRetrying: () => run((current) => current.stopRetrying()),
    end: () => run((current) => current.end())
  }
}

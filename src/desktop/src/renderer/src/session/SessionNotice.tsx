import { useId, useRef, useState } from 'react'
import { usePaneFocus } from '../pane/paneFocus'
import styles from './SessionNotice.module.css'

interface SessionNoticeProps {
  label: string
  text: string
  /** Interrupts a screen reader with the text when it appears. */
  urgent?: boolean
  /** Takes the focus when it appears. Not while the user searches the output. */
  takesFocus: boolean
  onSubmit?: () => void
  /** The buttons. */
  children: React.ReactNode
}

/**
 * Says above the output what became of the session, and offers to go on. It takes the focus itself and not a
 * button, so that what the user was still typing presses none.
 */
export function SessionNotice(props: SessionNoticeProps): React.JSX.Element {
  const { label, text, urgent, takesFocus, onSubmit, children } = props
  const reason = useId()
  const notice = useRef<HTMLFormElement>(null)

  // The end of a search gives the focus to the terminal, so a later change does not count.
  const [tookFocus] = useState(takesFocus)
  // Coming here later is no reason to interrupt. The text then describes the notice, which gets the focus.
  const [interrupts] = useState(urgent)
  usePaneFocus(notice, undefined, tookFocus)

  return (
    <form
      ref={notice}
      className={`cluster ${styles.notice}`}
      aria-label={label}
      aria-describedby={interrupts ? undefined : reason}
      tabIndex={-1}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit?.()
      }}
    >
      <p id={reason} className={styles.reason} role={interrupts ? 'alert' : undefined}>
        {text}
      </p>
      {children}
    </form>
  )
}

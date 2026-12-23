import { useRef, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { PrimaryButton } from '../controls/PrimaryButton'
import { EngineNotice } from '../engine/EngineNotice'
import { usePaneFocus } from '../pane/paneFocus'
import styles from './EndedNotice.module.css'

interface EndedNoticeProps {
  reason: string
  engine: EngineStatus
  /** Takes the focus when it appears. Not while the user searches the output. */
  takesFocus: boolean
  onReconnect: () => void
}

/**
 * Says why the session ended, above its output, and offers to go on. It takes the focus itself and not
 * its button, so that what the user was still typing does not press it.
 */
export function EndedNotice(props: EndedNoticeProps): React.JSX.Element {
  const { reason, engine, takesFocus, onReconnect } = props
  const notice = useRef<HTMLFormElement>(null)

  // The end of a search gives the focus to the terminal, so a later change does not count.
  const [tookFocus] = useState(takesFocus)
  usePaneFocus(notice, undefined, tookFocus)

  return (
    <form
      ref={notice}
      className={`cluster ${styles.notice}`}
      aria-label="Session ended"
      tabIndex={-1}
      onSubmit={(event) => {
        event.preventDefault()
        onReconnect()
      }}
    >
      <p className={styles.reason} role="alert">
        {reason}
      </p>
      <PrimaryButton disabled={engine.state !== 'running'}>Reconnect</PrimaryButton>
      {engine.state === 'failed' && <EngineNotice status={engine} />}
    </form>
  )
}

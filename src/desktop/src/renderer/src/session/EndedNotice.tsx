import { useLayoutEffect, useRef } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import { PrimaryButton } from '../controls/PrimaryButton'
import { EngineNotice } from '../engine/EngineNotice'
import styles from './EndedNotice.module.css'

interface EndedNoticeProps {
  reason: string
  engine: EngineStatus
  onReconnect: () => void
}

/**
 * Says why the session ended, above its output, and offers to go on. It takes the focus itself and not
 * its button, so that what the user was still typing does not press it.
 */
export function EndedNotice(props: EndedNoticeProps): React.JSX.Element {
  const { reason, engine, onReconnect } = props
  const notice = useRef<HTMLFormElement>(null)

  // Before the page handles another key, as in Prompt.
  useLayoutEffect(() => notice.current?.focus(), [])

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

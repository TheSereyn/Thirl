import type { EngineFailure, EngineStatus } from '../../../shared/engineStatus'
import styles from './EngineNotice.module.css'

const failures: Record<EngineFailure, { title: string; advice: string }> = {
  missing: {
    title: 'Part of Thirl is missing',
    advice: 'The engine, which makes the connections, could not be started. Reinstall Thirl.'
  },
  'no-answer': {
    title: 'Thirl’s engine did not answer',
    advice: 'The engine makes the connections. Close Thirl and open it again.'
  },
  'version-mismatch': {
    title: 'Thirl’s parts do not match',
    advice: 'The window and the engine come from different versions. Reinstall Thirl.'
  },
  stopped: {
    title: 'Thirl’s engine stopped',
    advice: 'The engine makes the connections. Close Thirl and open it again.'
  },
  'keeps-stopping': {
    title: 'Thirl’s engine keeps stopping',
    advice:
      'The engine makes the connections. It was restarted several times, so Thirl has given up. Close Thirl and open it again.'
  }
}

interface EngineNoticeProps {
  status: EngineStatus
  /** Whether a failure interrupts a screen reader. */
  urgent?: boolean
}

export function EngineNotice({ status, urgent = true }: EngineNoticeProps): React.JSX.Element {
  if (status.state === 'failed') {
    const { title, advice } = failures[status.reason]
    return (
      <div className={`stack ${styles.notice}`} role={urgent ? 'alert' : undefined}>
        <h2 className={styles.title}>{title}</h2>
        <p>{advice}</p>
      </div>
    )
  }

  return (
    <p className={styles.quiet} role="status">
      {status.state === 'starting' ? 'Starting the engine…' : 'Ready to connect.'}
    </p>
  )
}

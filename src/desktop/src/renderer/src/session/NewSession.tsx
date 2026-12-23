import { useId } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { Destination } from '../../../shared/session'
import { EngineNotice } from '../engine/EngineNotice'
import styles from './NewSession.module.css'
import { QuickConnect } from './QuickConnect'

interface NewSessionProps {
  engine: EngineStatus
  /** What to start with, so that it can be corrected. */
  destination: Destination
  /** Why the last attempt failed. */
  problem?: string
  /** What the user can do about it. */
  help?: React.ReactNode
  onConnect: (destination: Destination) => void
}

/** What a pane shows before it has a session. */
export function NewSession(props: NewSessionProps): React.JSX.Element {
  const { engine, destination, problem, help, onConnect } = props
  const titleId = useId()

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <div className={`stack ${styles.body}`}>
        <h2 id={titleId} className={styles.title}>
          New session
        </h2>
        <QuickConnect
          ready={engine.state === 'running'}
          destination={destination}
          problem={problem}
          autoFocus
          onConnect={onConnect}
        />
        {help}
        <EngineNotice status={engine} />
      </div>
    </section>
  )
}

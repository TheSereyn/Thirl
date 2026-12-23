import { useId } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { SessionKind, Destination } from '../../../shared/session'
import { EngineNotice } from '../engine/EngineNotice'
import styles from './NewSession.module.css'
import { QuickConnect } from './QuickConnect'

interface NewSessionProps {
  engine: EngineStatus
  /** The kind and the address to start with, so that they can be corrected. */
  kind: SessionKind
  address: string
  /** Why the last attempt failed. */
  problem?: string
  onConnect: (destination: Destination) => void
}

/** What a pane shows before it has a session. */
export function NewSession(props: NewSessionProps): React.JSX.Element {
  const { engine, kind, address, problem, onConnect } = props
  const titleId = useId()

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <div className={`stack ${styles.body}`}>
        <h2 id={titleId} className={styles.title}>
          New session
        </h2>
        <QuickConnect
          ready={engine.state === 'running'}
          kind={kind}
          address={address}
          problem={problem}
          autoFocus
          onConnect={onConnect}
        />
        <EngineNotice status={engine} />
      </div>
    </section>
  )
}

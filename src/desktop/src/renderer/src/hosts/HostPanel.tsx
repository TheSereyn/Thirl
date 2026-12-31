import { useId, useLayoutEffect, useRef } from 'react'
import type { Destination } from '../../../shared/session'
import { destinationOf } from '../session/sessionView'
import { kindNames } from '../session/words'
import styles from './HostPanel.module.css'
import type { HostsProblem, HostsState } from './useHosts'
import { titleOf } from './words'

const problems: Record<HostsProblem, string> = {
  damaged:
    'Your saved hosts are damaged, so Thirl cannot show them. The next host that you save starts a new list, and a copy of the old one stays beside it as hosts.json.damaged.',
  unavailable:
    'Thirl could not open your saved hosts. Check that you may read hosts.json in Thirl’s folder, and start Thirl again.'
}

interface HostPanelProps {
  state: HostsState
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The user asked for it, so it takes the focus when it appears. */
  takesFocus: boolean
  onAdd: () => void
  onOpen: (destination: Destination) => void
}

/** The saved hosts, at the left of the sessions. */
export function HostPanel(props: HostPanelProps): React.JSX.Element {
  const { state, ready, takesFocus, onAdd, onOpen } = props
  const { hosts, problem } = state
  const panel = useRef<HTMLElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    if (!takesFocus) return
    const first = panel.current?.querySelector<HTMLElement>('li button')
    ;(first ?? panel.current?.querySelector('button'))?.focus()
  }, [takesFocus])

  return (
    <nav ref={panel} className={styles.panel} aria-labelledby={titleId}>
      <header className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          Hosts
        </h2>
        <button disabled={!hosts} onClick={onAdd}>
          Add host
        </button>
      </header>
      {problem && (
        <p className={styles.problem} role="alert">
          {problems[problem]}
        </p>
      )}
      {!hosts && <p className={styles.hint}>Reading your saved hosts…</p>}
      {hosts?.length === 0 && !problem && (
        <p className={styles.hint}>No saved hosts yet. Add one to connect to it with a click.</p>
      )}
      {hosts && hosts.length > 0 && (
        <ul className={styles.list}>
          {hosts.map((host) => (
            <li key={host.id}>
              <button
                className={styles.host}
                title={host.address}
                disabled={!ready}
                // The second click of a double-click would open another session.
                onClick={(event) => event.detail < 2 && onOpen(destinationOf(host))}
              >
                <span className={styles.name}>{titleOf(host)}</span>
                <span className={styles.details}>
                  {kindNames[host.kind]}
                  {host.name && ` · ${host.address}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

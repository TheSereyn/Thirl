import { useId, useLayoutEffect, useRef } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import { kindNames } from '../session/words'
import styles from './HostPanel.module.css'
import type { HostsState } from './useHosts'
import { titleOf } from './words'

interface HostPanelProps {
  state: HostsState
  /** The user asked for it, so it takes the focus when it appears. */
  takesFocus: boolean
  onAdd: () => void
  onOpen: (host: SavedHost) => void
}

/** The saved hosts, at the left of the sessions. */
export function HostPanel(props: HostPanelProps): React.JSX.Element {
  const { state, takesFocus, onAdd, onOpen } = props
  const { hosts, isUnreadable } = state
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
      {isUnreadable && (
        <p className={styles.problem} role="alert">
          Thirl could not read your saved hosts, so this list is empty. The next host that you save
          starts a new list, and a copy of a damaged file stays beside it as hosts.json.damaged.
        </p>
      )}
      {hosts?.length === 0 && !isUnreadable && (
        <p className={styles.hint}>No saved hosts yet. Add one to connect to it with a click.</p>
      )}
      {hosts && hosts.length > 0 && (
        <ul className={styles.list}>
          {hosts.map((host) => (
            <li key={host.id}>
              <button
                className={styles.host}
                title={host.address}
                // The second click of a double-click would open another session.
                onClick={(event) => event.detail < 2 && onOpen(host)}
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

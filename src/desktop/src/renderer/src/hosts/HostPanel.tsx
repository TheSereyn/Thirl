import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import { Menu, type Corner } from '../controls/Menu'
import { progressByHost, type TabState, type WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'
import type { HostTask } from './HostDialogs'
import { HostRow } from './HostRow'
import { SessionRow } from './SessionRow'
import type { HostsProblem, HostsState } from './useHosts'
import { useRows } from './useRows'
import { titleOf } from './words'

const problems: Record<HostsProblem, string> = {
  damaged:
    'Your saved hosts are damaged, so Thirl cannot show them. The next host that you save starts a new list, and a copy of the old one stays beside it as hosts.json.damaged.',
  unavailable:
    'Thirl could not open your saved hosts. Check that you may read hosts.json in Thirl’s folder, and start Thirl again.'
}

interface HostPanelProps {
  state: HostsState
  /** The tabs that have or had one. */
  sessions: TabState[]
  /** The id of the tab that shows. */
  current: string
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The user asked for it, so it takes the focus when it appears. */
  takesFocus: boolean
  dispatch: (action: WorkspaceAction) => void
  onTask: (task: HostTask) => void
}

/** What is open and the saved hosts, at the left of the sessions. */
export function HostPanel(props: HostPanelProps): React.JSX.Element {
  const { state, sessions, current, ready, takesFocus, dispatch, onTask } = props
  const { hosts, problem } = state
  const panel = useRef<HTMLElement>(null)
  const [menu, setMenu] = useState<{ host: SavedHost; at: Corner }>()
  const id = useId()
  const rows = [...sessions, ...(hosts ?? [])].map((row) => row.id)
  const { stop, onReach, onKeyDown } = useRows(rows)

  const progress = progressByHost(sessions)

  useLayoutEffect(() => {
    if (!takesFocus) return
    const row = panel.current?.querySelector<HTMLElement>('[data-row]')
    ;(row ?? panel.current?.querySelector('button'))?.focus()
  }, [takesFocus])

  return (
    <nav ref={panel} className={styles.panel} aria-labelledby={`${id}-title`}>
      <header className={styles.header}>
        <h2 id={`${id}-title`} className={styles.title}>
          Hosts
        </h2>
        <button disabled={!hosts} onClick={() => onTask({ type: 'add' })}>
          Add host
        </button>
      </header>
      {problem && (
        <p className={styles.problem} role="alert">
          {problems[problem]}
        </p>
      )}
      <div className={styles.lists} onKeyDown={onKeyDown}>
        {sessions.length > 0 && (
          <>
            <h3 id={`${id}-open`} className={styles.section}>
              Open sessions
            </h3>
            <ul className={styles.list} aria-labelledby={`${id}-open`}>
              {sessions.map((session) => (
                <SessionRow
                  key={session.id}
                  id={session.id}
                  view={session.view}
                  isCurrent={session.id === current}
                  isStop={session.id === stop}
                  onReach={onReach}
                  dispatch={dispatch}
                />
              ))}
            </ul>
            <h3 id={`${id}-saved`} className={styles.section}>
              Saved hosts
            </h3>
          </>
        )}
        {!hosts && <p className={styles.hint}>Reading your saved hosts…</p>}
        {hosts?.length === 0 && !problem && (
          <p className={styles.hint}>No saved hosts yet. Add one to connect to it with a click.</p>
        )}
        {hosts && hosts.length > 0 && (
          <ul className={styles.list} aria-label="Saved hosts">
            {hosts.map((host) => (
              <HostRow
                key={host.id}
                host={host}
                progress={progress.get(host.id)}
                ready={ready}
                isStop={host.id === stop}
                onReach={onReach}
                onMenu={setMenu}
                dispatch={dispatch}
              />
            ))}
          </ul>
        )}
      </div>
      {menu && ready && (
        <Menu
          label={`Actions for ${titleOf(menu.host)}`}
          at={menu.at}
          items={[
            {
              label: 'Open another session',
              onSelect: () => dispatch({ type: 'connect', host: menu.host, another: true })
            },
            { label: 'Edit', onSelect: () => onTask({ type: 'edit', host: menu.host }) },
            {
              label: 'Delete',
              onSelect: () => {
                const index = rows.indexOf(menu.host.id)
                const next = rows[index + 1] ?? rows[index - 1]
                onTask({ type: 'delete', host: menu.host, next })
              }
            }
          ]}
          onClose={() => setMenu(undefined)}
        />
      )}
    </nav>
  )
}

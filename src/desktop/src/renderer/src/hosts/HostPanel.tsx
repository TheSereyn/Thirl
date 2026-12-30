import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import { Menu } from '../controls/Menu'
import { ProgressMark } from '../session/ProgressMark'
import { progressOf } from '../session/sessionView'
import { describeProgress, kindNames, nameOf } from '../session/words'
import { sessionsWith, type PaneState, type WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'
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
  /** Those that have a tab, in its order. */
  sessions: PaneState[]
  /** The id of the pane that the user works in. */
  current: string
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The user asked for it, so it takes the focus when it appears. */
  takesFocus: boolean
  dispatch: (action: WorkspaceAction) => void
  onAdd: () => void
}

/** What is open and the saved hosts, at the left of the sessions. */
export function HostPanel(props: HostPanelProps): React.JSX.Element {
  const { state, sessions, current, ready, takesFocus, dispatch, onAdd } = props
  const { hosts, problem } = state
  const panel = useRef<HTMLElement>(null)
  const [menu, setMenu] = useState<{ host: SavedHost; at: { x: number; y: number } }>()
  const id = useId()
  const { row, onKeyDown } = useRows([
    ...sessions.map((session) => session.id),
    ...(hosts ?? []).map((host) => host.id)
  ])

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
        <button disabled={!hosts} onClick={onAdd}>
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
              {sessions.map(({ id, view }) => (
                <li key={id} className={styles.item}>
                  <button
                    {...row(id)}
                    className={styles.row}
                    title={view.address}
                    aria-current={id === current}
                    onClick={() => dispatch({ type: 'show', pane: id })}
                  >
                    <span className={styles.name}>
                      <ProgressMark progress={progressOf(view)} />
                      <span className={styles.text}>{nameOf(view)}</span>
                    </span>
                    <span className={styles.details}>{describeProgress(view)}</span>
                  </button>
                </li>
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
            {hosts.map((host) => {
              const [open] = sessionsWith(sessions, host.id)
              return (
                <li
                  key={host.id}
                  className={styles.item}
                  // From the keyboard as well, with Shift+F10 or the menu key.
                  onContextMenu={(event) => {
                    event.preventDefault()
                    const { left, bottom } = event.currentTarget.getBoundingClientRect()
                    const isMouse = event.button === 2
                    const { clientX, clientY } = event
                    setMenu({
                      host,
                      at: isMouse ? { x: clientX, y: clientY } : { x: left, y: bottom }
                    })
                  }}
                >
                  <button
                    {...row(host.id)}
                    className={styles.row}
                    title={host.address}
                    disabled={!ready}
                    onClick={() => dispatch({ type: 'connect', host })}
                  >
                    <span className={styles.name}>
                      {open && <ProgressMark progress={progressOf(open.view)} />}
                      <span className={styles.text}>{titleOf(host)}</span>
                    </span>
                    <span className={styles.details}>
                      {kindNames[host.kind]}
                      {host.name && ` · ${host.address}`}
                      {open && <span className="visually-hidden">, open</span>}
                    </span>
                  </button>
                  <button
                    className={styles.more}
                    tabIndex={row(host.id).tabIndex}
                    aria-label={`Actions for ${titleOf(host)}`}
                    aria-haspopup="menu"
                    title="Actions"
                    onClick={(event) => {
                      const { left, bottom } = event.currentTarget.getBoundingClientRect()
                      setMenu({ host, at: { x: left, y: bottom } })
                    }}
                  >
                    ⋯
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {menu && (
        <Menu
          label={`Actions for ${titleOf(menu.host)}`}
          at={menu.at}
          items={[
            {
              label: 'Open another session',
              onSelect: () => dispatch({ type: 'connect', host: menu.host, another: true })
            }
          ]}
          onClose={() => setMenu(undefined)}
        />
      )}
    </nav>
  )
}

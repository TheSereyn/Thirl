import { useId, useLayoutEffect, useState } from 'react'
import { Menu, type MenuItem } from '../controls/Menu'
import { progressByHost, type TabState, type WorkspaceAction } from '../workspace/workspace'
import { focusHosts } from './focusHosts'
import type { HostTask } from './HostDialogs'
import styles from './HostPanel.module.css'
import { PlaceRows, type RowMenu } from './PlaceRows'
import { SessionRow } from './SessionRow'
import { rowsIn, type Place } from './tree'
import type { HostsProblem, HostsState } from './useHosts'
import { useRows } from './useRows'
import { titleOf } from './words'

const problems: Record<HostsProblem, string> = {
  damaged:
    'Your saved hosts are damaged, so Thirl cannot show them. The next host or folder that you add starts a new list, and a copy of the old one stays beside it as hosts.json.damaged.',
  unavailable:
    'Thirl could not open your saved hosts. Check that you may read hosts.json in Thirl’s folder, and start Thirl again.'
}

interface HostPanelProps {
  state: HostsState
  /** What the list holds. */
  tree: Place
  /** The ids of the folders that do not show what they hold. */
  closed: ReadonlySet<string>
  onClosed: (closed: ReadonlySet<string>) => void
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
  const { state, tree, closed, onClosed, sessions, current, ready } = props
  const { takesFocus, dispatch, onTask } = props
  const { list, problem } = state
  const isEmpty = tree.folders.length + tree.hosts.length === 0
  const [menu, setMenu] = useState<RowMenu>()
  const id = useId()
  const rows = [...sessions.map((session) => session.id), ...rowsIn(tree, closed)]
  const { stop, onReach, onKeyDown } = useRows(rows)

  useLayoutEffect(() => {
    if (takesFocus) focusHosts()
  }, [takesFocus])

  const toggle = (folder: string): void => {
    const next = new Set(closed)
    if (!next.delete(folder)) next.add(folder)
    onClosed(next)
  }

  const itemsOf = (menu: RowMenu): MenuItem[] => {
    if ('host' in menu) {
      const { host } = menu
      const index = rows.indexOf(host.id)
      const next = rows[index + 1] ?? rows[index - 1]
      return [
        {
          label: 'Open another session',
          onSelect: () => dispatch({ type: 'connect', host, another: true })
        },
        { label: 'Edit', onSelect: () => onTask({ type: 'edit', host }) },
        { label: 'Delete', onSelect: () => onTask({ type: 'delete', host, next }) }
      ]
    }
    const { place } = menu
    const { id } = place.folder
    // The user wants to see what is added.
    const open = (): void => onClosed(new Set([...closed].filter((folder) => folder !== id)))
    return [
      {
        label: 'Add host here',
        onSelect: () => {
          open()
          onTask({ type: 'add', folderId: id })
        }
      },
      {
        label: 'New folder here',
        onSelect: () => {
          open()
          onTask({ type: 'addFolder', around: place })
        }
      },
      { label: 'Rename', onSelect: () => onTask({ type: 'renameFolder', place }) },
      {
        label: 'Delete',
        onSelect: () =>
          // The rows below can go with it.
          onTask({ type: 'deleteFolder', place, next: rows[rows.indexOf(id) - 1] })
      }
    ]
  }
  const menuName = menu && ('host' in menu ? titleOf(menu.host) : menu.place.folder.name)

  return (
    <nav data-hosts className={styles.panel} aria-labelledby={`${id}-title`}>
      <header className={styles.header}>
        <h2 id={`${id}-title`} className={styles.title}>
          Hosts
        </h2>
        <button disabled={!list} onClick={() => onTask({ type: 'add' })}>
          Add host
        </button>
        <button disabled={!list} onClick={() => onTask({ type: 'addFolder' })}>
          New folder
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
            <h3 className={styles.section}>Saved hosts</h3>
          </>
        )}
        {!list && <p className={styles.hint}>Reading your saved hosts…</p>}
        {list && isEmpty && !problem && (
          <p className={styles.hint}>No saved hosts yet. Add one to connect to it with a click.</p>
        )}
        {!isEmpty && (
          <PlaceRows
            place={tree}
            label="Saved hosts"
            closed={closed}
            onToggle={toggle}
            progress={progressByHost(sessions)}
            ready={ready}
            stop={stop}
            onReach={onReach}
            onMenu={setMenu}
            dispatch={dispatch}
          />
        )}
      </div>
      {menu && ready && (
        <Menu
          label={`Actions for ${menuName}`}
          at={menu.at}
          items={itemsOf(menu)}
          onClose={() => setMenu(undefined)}
        />
      )}
    </nav>
  )
}

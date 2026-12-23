import type { Direction } from '../workspace/layout'
import type { WorkspaceAction } from '../workspace/workspace'
import styles from './PaneActions.module.css'

interface PaneActionsProps {
  pane: string
  /** It shows output. */
  canSearch: boolean
  /** Its tab has other panes. */
  isSplit: boolean
  dispatch: (action: WorkspaceAction) => void
}

/** What the user can do with a pane, for the mouse. Each has a key as well. */
export function PaneActions(props: PaneActionsProps): React.JSX.Element {
  const { pane, canSearch, isSplit, dispatch } = props
  // The pane would otherwise take the click as well, and the focus back from the one that it leads to.
  const act = (event: React.MouseEvent, action: WorkspaceAction): void => {
    event.stopPropagation()
    dispatch(action)
  }
  const split = (label: string, keys: string, direction: Direction): React.JSX.Element => (
    <button
      className={styles.action}
      aria-label={label}
      aria-keyshortcuts={keys}
      title={`${label} (${keys.replace('Control', 'Ctrl')})`}
      onClick={(event) => act(event, { type: 'split', pane, direction })}
    >
      <span className={styles.halves} data-direction={direction} />
    </button>
  )

  return (
    <div className={styles.actions}>
      {canSearch && (
        <button
          className={styles.action}
          aria-label="Search"
          aria-keyshortcuts="Control+Shift+F"
          title="Search (Ctrl+Shift+F)"
          onClick={(event) => act(event, { type: 'search', pane })}
        >
          <span className={styles.lens} />
        </button>
      )}
      {split('Split right', 'Control+Shift+D', 'row')}
      {split('Split below', 'Control+Shift+E', 'column')}
      {isSplit && (
        <button
          className={styles.action}
          aria-label="Close pane"
          aria-keyshortcuts="Control+Shift+W"
          title="Close pane (Ctrl+Shift+W)"
          onClick={(event) => act(event, { type: 'close', pane })}
        >
          ×
        </button>
      )}
    </div>
  )
}

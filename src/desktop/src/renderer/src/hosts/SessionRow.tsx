import { memo } from 'react'
import { ProgressMark } from '../session/ProgressMark'
import { progressOf, type SessionView } from '../session/sessionView'
import { describeRow, nameOf } from '../session/words'
import type { WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'

interface SessionRowProps {
  /** The id of its tab. */
  id: string
  view: SessionView
  /** It uses details from before its host was changed. */
  isEarlier: boolean
  /** The user works in it. */
  isCurrent: boolean
  /** Tab stops here. See useRows. */
  isStop: boolean
  onReach: (id: string) => void
  dispatch: (action: WorkspaceAction) => void
}

/** A session in the list, which takes the user to it. */
export const SessionRow = memo(function SessionRow(props: SessionRowProps): React.JSX.Element {
  const { id, view, isEarlier, isCurrent, isStop, onReach, dispatch } = props

  return (
    <li className={styles.item}>
      <button
        data-row={id}
        className={styles.row}
        title={view.address}
        aria-current={isCurrent}
        tabIndex={isStop ? 0 : -1}
        onFocus={() => onReach(id)}
        onClick={() => dispatch({ type: 'select', tab: id })}
      >
        <span className={styles.name}>
          <ProgressMark progress={progressOf(view)} />
          <span className={styles.text}>{nameOf(view)}</span>
        </span>
        <span className={styles.details}>{describeRow(view, isEarlier)}</span>
      </button>
    </li>
  )
})

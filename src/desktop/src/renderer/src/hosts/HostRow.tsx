import { memo } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import type { Corner } from '../controls/Menu'
import { ProgressMark } from '../session/ProgressMark'
import type { Progress } from '../session/sessionView'
import { kindNames } from '../session/words'
import type { WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'
import { titleOf } from './words'

interface HostRowProps {
  host: SavedHost
  /** Of its first open session. */
  progress: Progress | undefined
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** Tab stops here. See useRows. */
  isStop: boolean
  onReach: (id: string) => void
  onMenu: (menu: { host: SavedHost; at: Corner }) => void
  dispatch: (action: WorkspaceAction) => void
}

function below(element: Element): Corner {
  const { left, bottom } = element.getBoundingClientRect()
  return { x: left, y: bottom }
}

/** A saved host in the list, which opens a session or goes to the open one. */
export const HostRow = memo(function HostRow(props: HostRowProps): React.JSX.Element {
  const { host, progress, ready, isStop, onReach, onMenu, dispatch } = props
  const tabIndex = isStop ? 0 : -1

  return (
    <li
      className={styles.item}
      // From the keyboard as well, with Shift+F10 or the menu key.
      onContextMenu={(event) => {
        event.preventDefault()
        if (!ready) return
        const isMouse = event.button === 2
        const { clientX, clientY, currentTarget } = event
        onMenu({ host, at: isMouse ? { x: clientX, y: clientY } : below(currentTarget) })
      }}
    >
      <button
        data-row={host.id}
        className={styles.row}
        title={host.address}
        disabled={!ready}
        tabIndex={tabIndex}
        onFocus={() => onReach(host.id)}
        onClick={() => dispatch({ type: 'connect', host })}
      >
        <span className={styles.name}>
          {progress && <ProgressMark progress={progress} />}
          <span className={styles.text}>{titleOf(host)}</span>
        </span>
        <span className={styles.details}>
          {kindNames[host.kind]}
          {host.name && ` · ${host.address}`}
          {progress && <span className="visually-hidden">, open</span>}
        </span>
      </button>
      <button
        className={styles.more}
        disabled={!ready}
        tabIndex={tabIndex}
        aria-label={`Actions for ${titleOf(host)}`}
        aria-haspopup="menu"
        title="Actions"
        onClick={(event) => onMenu({ host, at: below(event.currentTarget) })}
      >
        ⋯
      </button>
    </li>
  )
})

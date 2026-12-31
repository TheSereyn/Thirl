import { memo } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import type { Corner } from '../controls/Menu'
import { ProgressMark } from '../session/ProgressMark'
import type { Progress } from '../session/sessionView'
import { kindNames } from '../session/words'
import type { WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'
import { RowWithMenu } from './RowWithMenu'
import { titleOf } from './words'

interface HostRowProps {
  host: SavedHost
  /** The names of the folders around it, when the list does not show them. */
  path?: string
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

/** A saved host in the list, which opens a session or goes to the open one. */
export const HostRow = memo(function HostRow(props: HostRowProps): React.JSX.Element {
  const { host, path, progress, ready, isStop, onReach, onMenu, dispatch } = props

  return (
    <li>
      <RowWithMenu
        id={host.id}
        name={titleOf(host)}
        ready={ready}
        isStop={isStop}
        onReach={onReach}
        onMenu={(at) => onMenu({ host, at })}
        title={path ? `${host.address}\n${path}` : host.address}
        disabled={!ready}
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
        {path && <span className={styles.details}>In {path}</span>}
      </RowWithMenu>
    </li>
  )
})

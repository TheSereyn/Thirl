import type { SavedHost } from '../../../shared/hosts'
import type { Corner } from '../controls/Menu'
import type { Progress } from '../session/sessionView'
import type { WorkspaceAction } from '../workspace/workspace'
import styles from './HostPanel.module.css'
import { HostRow } from './HostRow'
import { RowWithMenu } from './RowWithMenu'
import { countHosts, type FolderPlace, type Place } from './tree'
import { countOf } from './words'

/** What a menu is about, and where it opens. */
export type RowMenu = ({ host: SavedHost } | { place: FolderPlace }) & { at: Corner }

interface PlaceRowsProps {
  place: Place
  /** What a screen reader calls it. */
  label: string
  /** The ids of the folders that do not show what they hold. */
  closed: ReadonlySet<string>
  onToggle: (folder: string) => void
  /** How the open session of each host is doing. */
  progress: Map<string, Progress>
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The row where Tab stops. See useRows. */
  stop: string | undefined
  onReach: (id: string) => void
  onMenu: (menu: RowMenu) => void
  dispatch: (action: WorkspaceAction) => void
}

/** The folders and then the hosts in one place, with what is in each open folder below it. */
export function PlaceRows(props: PlaceRowsProps): React.JSX.Element {
  const { place, label, closed, onToggle, progress, ready, stop, onReach, onMenu } = props

  return (
    <ul className={styles.list} aria-label={label}>
      {place.folders.map((inner) => {
        const { id, name } = inner.folder
        const isOpen = !closed.has(id)
        return (
          <li key={id}>
            <RowWithMenu
              id={id}
              name={name}
              ready={ready}
              isStop={id === stop}
              onReach={onReach}
              onMenu={(at) => onMenu({ place: inner, at })}
              title={name}
              aria-expanded={isOpen}
              onClick={() => onToggle(id)}
              onKeyDown={(event) => {
                if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
                if (event.key === (isOpen ? 'ArrowLeft' : 'ArrowRight')) onToggle(id)
              }}
            >
              <span className={styles.name}>
                <span className={styles.arrow} aria-hidden="true" />
                <span className={styles.text}>{name}</span>
                <span className={styles.count}>{countOf(countHosts(inner), 'host')}</span>
              </span>
            </RowWithMenu>
            {isOpen && <PlaceRows {...props} place={inner} label={name} />}
          </li>
        )
      })}
      {place.hosts.map((host) => (
        <HostRow
          key={host.id}
          host={host}
          progress={progress.get(host.id)}
          ready={ready}
          isStop={host.id === stop}
          onReach={onReach}
          onMenu={onMenu}
          dispatch={props.dispatch}
        />
      ))}
    </ul>
  )
}

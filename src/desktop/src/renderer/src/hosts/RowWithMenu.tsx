import type { Corner } from '../controls/Menu'
import styles from './HostPanel.module.css'

interface RowWithMenuProps extends React.ComponentProps<'button'> {
  id: string
  /** What the list calls it. */
  name: string
  /** Whether the engine is there. */
  ready: boolean
  /** Tab stops here. See useRows. */
  isStop: boolean
  onReach: (id: string) => void
  onMenu: (at: Corner) => void
}

function below(element: Element): Corner {
  const { left, bottom } = element.getBoundingClientRect()
  return { x: left, y: bottom }
}

/** A row of the list, with a button for its menu. The children are what it shows. */
export function RowWithMenu(props: RowWithMenuProps): React.JSX.Element {
  const { id, name, ready, isStop, onReach, onMenu, ...button } = props
  const tabIndex = isStop ? 0 : -1

  return (
    <div
      className={styles.item}
      // From the keyboard as well, with Shift+F10 or the menu key.
      onContextMenu={(event) => {
        event.preventDefault()
        if (!ready) return
        const isMouse = event.button === 2
        const { clientX, clientY, currentTarget } = event
        onMenu(isMouse ? { x: clientX, y: clientY } : below(currentTarget))
      }}
    >
      <button
        data-row={id}
        className={styles.row}
        tabIndex={tabIndex}
        onFocus={() => onReach(id)}
        {...button}
      />
      <button
        className={styles.more}
        disabled={!ready}
        tabIndex={tabIndex}
        aria-label={`Actions for ${name}`}
        aria-haspopup="menu"
        title="Actions"
        onClick={(event) => onMenu(below(event.currentTarget))}
      >
        ⋯
      </button>
    </div>
  )
}

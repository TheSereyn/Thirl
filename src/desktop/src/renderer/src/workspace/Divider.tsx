import type { CSSProperties } from 'react'
import styles from './Divider.module.css'
import { minRatio, type Place, type Split } from './layout'
import type { WorkspaceAction } from './workspace'
import { insetOf } from './place'

/** How far one key press moves it. */
const step = 0.02

interface DividerProps {
  split: Split
  /** The space that it divides. */
  place: Place
  dispatch: (action: WorkspaceAction) => void
}

/** The line between two panes. The mouse drags it, and with the focus the arrows move it. */
export function Divider({ split, place, dispatch }: DividerProps): React.JSX.Element {
  const { id, direction, ratio } = split
  const isRow = direction === 'row'
  const resize = (ratio: number): void => dispatch({ type: 'resize', split: id, ratio })

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
    const next = {
      [isRow ? 'ArrowLeft' : 'ArrowUp']: ratio - step,
      [isRow ? 'ArrowRight' : 'ArrowDown']: ratio + step,
      Home: minRatio,
      End: 1 - minRatio
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    resize(next)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLElement>): void => {
    const tab = event.currentTarget.parentElement?.parentElement
    if (!tab || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { x, y, width, height } = tab.getBoundingClientRect()
    // Another tab shows by now.
    if (width === 0 || height === 0) return
    const at = isRow ? (event.clientX - x) / width : (event.clientY - y) / height
    const [start, end] = isRow ? [place.left, place.right] : [place.top, place.bottom]
    resize((at - start) / (end - start))
  }

  return (
    // The space that it divides, so that the line has its place in it.
    <div
      className={styles.space}
      style={{ '--inset': insetOf(place), '--ratio': `${ratio * 100}%` } as CSSProperties}
    >
      <div
        className={styles.divider}
        role="separator"
        aria-label="Divider between panes"
        aria-orientation={isRow ? 'vertical' : 'horizontal'}
        aria-valuemin={minRatio * 100}
        aria-valuemax={100 - minRatio * 100}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        // The keys stay with the pane while the mouse drags.
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}

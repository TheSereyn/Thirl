import { useEffect, useRef } from 'react'
import { describeTab, describeTabState, nameOf } from '../session/words'
import styles from './TabStrip.module.css'
import { tabId, type PaneState, type WorkspaceAction } from './workspace'

interface TabStripProps {
  panes: PaneState[]
  current: string
  dispatch: (action: WorkspaceAction) => void
}

/**
 * The tabs. With the arrows the user moves along them, and Enter goes to one. So passing a tab does not
 * throw the focus into its terminal.
 */
export function TabStrip({ panes, current, dispatch }: TabStripProps): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.getElementById(tabId(current))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  const onKeyDown = (event: React.KeyboardEvent, pane: string): void => {
    if (event.key === 'Delete') return dispatch({ type: 'close', id: pane })
    const tabs = [...(strip.current?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])]
    const index = panes.findIndex(({ id }) => id === pane)
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: -1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    tabs.at(next)?.focus()
  }

  return (
    <div ref={strip} className={styles.strip} role="tablist" aria-label="Sessions">
      {panes.map(({ id, view }) => {
        const name = nameOf(view.address)
        const label = describeTab(view.address, view.status)
        return (
          <div key={id} className={styles.tab} role="presentation" data-current={id === current}>
            <button
              id={tabId(id)}
              className={styles.name}
              role="tab"
              aria-selected={id === current}
              aria-controls={id}
              aria-keyshortcuts="Delete"
              tabIndex={id === current ? 0 : -1}
              aria-label={label}
              title={label}
              // A click goes to the pane, so it must not take the focus from there first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => dispatch({ type: 'select', id })}
              onKeyDown={(event) => onKeyDown(event, id)}
            >
              <span
                className={styles.mark}
                data-state={describeTabState(view.status)}
                aria-hidden="true"
              />
              <span className={styles.address}>{name}</span>
            </button>
            {/* For the mouse. From the keyboard it is Delete here, or Ctrl+Shift+W anywhere. */}
            <button
              className={styles.close}
              aria-hidden="true"
              tabIndex={-1}
              title={`Close ${name}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => dispatch({ type: 'close', id })}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}

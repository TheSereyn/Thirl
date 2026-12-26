import { useEffect, useRef } from 'react'
import { isNotEncrypted, progressOf } from '../session/sessionView'
import { describeTab, nameOf } from '../session/words'
import styles from './TabStrip.module.css'
import { currentPane, nameId, type TabState, type WorkspaceAction } from './workspace'

interface TabStripProps {
  tabs: TabState[]
  current: string
  dispatch: (action: WorkspaceAction) => void
}

/**
 * The tabs. With the arrows the user moves along them, and Enter goes to one. So passing a tab does not
 * throw the focus into its terminal.
 */
export function TabStrip({ tabs, current, dispatch }: TabStripProps): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null)

  // Also when the strip gets less room, because the counts or a narrower window take it.
  useEffect(() => {
    const show = (): void =>
      document
        .getElementById(nameId(current))
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    show()
    const observer = new ResizeObserver(show)
    observer.observe(strip.current!)
    return () => observer.disconnect()
  }, [current])

  const onKeyDown = (event: React.KeyboardEvent, tab: string): void => {
    if (event.key === 'Delete') return dispatch({ type: 'closeTab', tab })
    const names = [...(strip.current?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])]
    const index = tabs.findIndex(({ id }) => id === tab)
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: -1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    names.at(next)?.focus()
  }

  return (
    <div ref={strip} className={styles.strip} role="tablist" aria-label="Sessions">
      {tabs.map((tab) => {
        const { id, panes } = tab
        const { view, title, editing } = currentPane(tab)
        const name = title ?? nameOf(view.address)
        const label = editing
          ? name
          : describeTab({ ...view, address: title ?? view.address }, panes.length)
        return (
          <div key={id} className={styles.tab} role="presentation" data-current={id === current}>
            <button
              id={nameId(id)}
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
              onClick={() => dispatch({ type: 'select', tab: id })}
              onKeyDown={(event) => onKeyDown(event, id)}
            >
              {!editing && (
                <span className={styles.mark} data-progress={progressOf(view)} aria-hidden="true" />
              )}
              <span className={styles.address}>{name}</span>
              {isNotEncrypted(view) && <span className={styles.notEncrypted}>Not encrypted</span>}
              {panes.length > 1 && <span className={styles.count}>{panes.length}</span>}
            </button>
            {/* For the mouse. From the keyboard it is Delete here. */}
            <button
              className={styles.close}
              aria-hidden="true"
              tabIndex={-1}
              title={`Close ${name}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => dispatch({ type: 'closeTab', tab: id })}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}

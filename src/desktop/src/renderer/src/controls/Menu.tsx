import { useLayoutEffect, useRef } from 'react'
import styles from './Menu.module.css'

export interface MenuItem {
  label: string
  onSelect: () => void
}

/** A place in the window, in pixels. */
export interface Corner {
  x: number
  y: number
}

interface MenuProps {
  label: string
  items: MenuItem[]
  /** Where its top left corner goes. */
  at: Corner
  onClose: () => void
}

/** A list of actions over the page. It closes when the user picks one or goes elsewhere, and gives the focus back. */
export function Menu({ label, items, at, onClose }: MenuProps): React.JSX.Element {
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = menu.current
    if (!element || element.matches(':popover-open')) return
    element.showPopover()
    // Never beyond the edges of the window.
    const { offsetWidth, offsetHeight } = element
    element.style.setProperty('--x', `${Math.max(0, Math.min(at.x, innerWidth - offsetWidth))}px`)
    element.style.setProperty('--y', `${Math.max(0, Math.min(at.y, innerHeight - offsetHeight))}px`)
    element.querySelector('button')?.focus()
  }, [at])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Tab') return menu.current?.hidePopover()
    const all = [...(menu.current?.querySelectorAll('button') ?? [])]
    const index = all.findIndex((item) => item === document.activeElement)
    const next = {
      ArrowUp: index - 1,
      ArrowDown: (index + 1) % all.length,
      Home: 0,
      End: -1
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    all.at(next)?.focus()
  }

  return (
    <div
      ref={menu}
      className={styles.menu}
      popover="auto"
      role="menu"
      aria-label={label}
      onToggle={(event) => event.newState === 'closed' && onClose()}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover()
      }}
    >
      {items.map(({ label, onSelect }) => (
        <button
          key={label}
          className={styles.item}
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            // First, because the action can move the focus.
            menu.current?.hidePopover()
            onSelect()
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

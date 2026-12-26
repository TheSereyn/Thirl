// PROTOTYPE. Small parts that more than one variant uses.
import { useId, useState } from 'react'
import { kindNames } from '../session/words'
import { useLibrary } from './context'
import { useActions } from './dialogs'
import type { Suggestions } from './extras'
import {
  addressOf,
  describeSelection,
  pathText,
  search,
  titleOf,
  type Connection,
  type Library
} from './model'
import styles from './prototype.module.css'

export function describeRow(library: Library, connection: Connection, hasFolder: boolean): string {
  const { name, kind, folder } = connection
  const path = hasFolder && pathText(library, folder)
  return [titleOf(connection), name && addressOf(connection), kindNames[kind], path && `in ${path}`]
    .filter(Boolean)
    .join(', ')
}

export function Running({ connection }: { connection: Connection }): React.ReactNode {
  const { running } = useLibrary()
  const count = running.get(connection.id) ?? 0
  if (!count) return null
  const label = `${count} running`
  return (
    <span className={styles.running} title={label}>
      <span className="visually-hidden">{label}</span>
      {count > 1 && count}
    </span>
  )
}

export function ConnectionRow(props: {
  connection: Connection
  showsFolder: boolean
}): React.JSX.Element {
  const { connection, showsFolder } = props
  const { library } = useLibrary()
  const { name, kind, folder } = connection
  const path = showsFolder && pathText(library, folder)
  return (
    <>
      <span className={styles.name}>
        {titleOf(connection)}
        {(name || path) && (
          <span className={styles.detail}>
            {[name && addressOf(connection), path].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      <Running connection={connection} />
      <span className={styles.kind}>{kindNames[kind]}</span>
    </>
  )
}

/** What the user can do with several, and how to take back the last deletion. */
export function UndoBar({
  selected,
  pane
}: {
  selected: string[]
  pane?: string
}): React.ReactNode {
  const { library, change, say } = useLibrary()
  const actions = useActions(selected, pane)
  const [dismissed, setDismissed] = useState<object>()
  const { deleted } = library
  return (
    <>
      {selected.length > 1 && (
        <div className={styles.bar} role="toolbar" aria-label="Selected">
          <span>{describeSelection(library, selected)}</span>
          {actions.map(
            (action) =>
              action && (
                <button key={action.name} onClick={action.run}>
                  {action.name.replace(/^Open .*/, 'Open')}
                </button>
              )
          )}
        </div>
      )}
      {deleted && dismissed !== deleted && (
        <div className={styles.bar} role="status">
          <span>{deleted.text}.</span>
          <button
            onClick={() => {
              change({ type: 'undo' })
              say(`Brought back what was deleted.`)
            }}
          >
            Undo
          </button>
          <button
            className={styles.quiet}
            aria-label="Dismiss"
            onClick={() => setDismissed(deleted)}
          >
            ×
          </button>
        </div>
      )}
    </>
  )
}

/** Saved connections below the address in quick connect. Enter without picking still takes the address. */
export function useSuggestions(text: string): Suggestions {
  const { library, open } = useLibrary()
  const [index, setIndex] = useState(-1)
  const [hiddenFor, setHiddenFor] = useState<string>()
  const [hasFocus, setFocus] = useState(false)
  const id = useId()
  const found = text.trim() ? search(library, text).slice(0, 6) : []
  const isOpen = found.length > 0 && hasFocus && hiddenFor !== text
  const picked = isOpen ? found[index] : undefined
  return {
    field: {
      role: 'combobox',
      'aria-expanded': isOpen,
      'aria-controls': id,
      'aria-autocomplete': 'list',
      'aria-activedescendant': picked && `${id}-${picked.id}`,
      onFocus: () => setFocus(true),
      onBlur: () => setFocus(false),
      onInput: () => setIndex(-1),
      onKeyDown: (event) => {
        if (!isOpen) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const step = event.key === 'ArrowDown' ? 1 : -1
          setIndex(Math.max(-1, Math.min(found.length - 1, index + step)))
        }
        if (event.key === 'Escape') setHiddenFor(text)
        if (event.key === 'Enter' && picked) {
          event.preventDefault()
          open([picked.id], event.ctrlKey ? 'row' : 'tab')
        }
      }
    },
    list: isOpen && (
      <div id={id} role="listbox" aria-label="Saved connections" className={styles.suggestions}>
        {found.map((connection, at) => (
          <div
            key={connection.id}
            id={`${id}-${connection.id}`}
            role="option"
            aria-selected={at === index}
            aria-label={describeRow(library, connection, true)}
            className={styles.row}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open([connection.id])}
          >
            <ConnectionRow connection={connection} showsFolder />
          </div>
        ))}
      </div>
    )
  }
}

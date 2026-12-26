// PROTOTYPE. The library beside the tabs. A tree of folders, which a search or a tag turns into a flat list.
import { useState } from 'react'
import { useLibrary, useSelection } from './context'
import { folderLabel } from './dialogs'
import {
  allIn,
  blank,
  countText,
  describeSelection,
  directlyIn,
  foldersIn,
  isFolderId,
  refuseMove,
  search,
  tagsOf,
  titleOf,
  type Library
} from './model'
import { ConnectionRow, describeRow, UndoBar } from './parts'
import styles from './prototype.module.css'

interface Row {
  id: string
  depth: number
}

function treeRows(library: Library, open: Set<string>, parent?: string, depth = 0): Row[] {
  return [
    ...foldersIn(library, parent).flatMap(({ id }) => [
      { id, depth },
      ...(open.has(id) ? treeRows(library, open, id, depth + 1) : [])
    ]),
    ...directlyIn(library, parent).map(({ id }) => ({ id, depth }))
  ]
}

export function SidePanel({ onHide }: { onHide: () => void }): React.JSX.Element {
  const { library, show, change, say } = useLibrary()
  const [text, setText] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [width, setWidth] = useState(22)
  const [over, setOver] = useState<string>()
  const [opened, setOpened] = useState(new Set<string>())
  const tagged = library.connections.filter((each) => tags.every((tag) => each.tags.includes(tag)))
  const found = text.trim() || tags.length ? search(library, text, tagged) : undefined
  const rows = found ? found.map(({ id }) => ({ id, depth: 0 })) : treeRows(library, opened)
  const itemOf = (id: string): string => {
    const connection = library.connections.find((each) => each.id === id)
    return connection
      ? titleOf(connection)
      : (library.folders.find((each) => each.id === id)?.name ?? '')
  }
  const toggle = (id: string, isOpen = !opened.has(id)): void => {
    const next = new Set(opened)
    if (isOpen) next.add(id)
    else next.delete(id)
    setOpened(next)
  }
  const list = useSelection(
    rows.map(({ id }) => id),
    itemOf,
    {
      prefix: 'side-',
      onKey: ({ key, ctrlKey }, id) => {
        if (key === 'F2') {
          const draft = library.connections.find((each) => each.id === id)
          const folder = library.folders.find((each) => each.id === id)
          if (draft) show({ kind: 'edit', draft })
          if (folder) show({ kind: 'folder', folder })
          return true
        }
        // In a tree, Enter on a folder opens the folder and not its sessions.
        if (key === 'Enter' && !ctrlKey && isFolderId(id) && list.targets.length === 1) {
          toggle(id)
          return true
        }
        if (found || (key !== 'ArrowLeft' && key !== 'ArrowRight')) return false
        const parent = isFolderId(id)
          ? library.folders.find((each) => each.id === id)?.parent
          : library.connections.find((each) => each.id === id)?.folder
        if (key === 'ArrowRight' && isFolderId(id)) {
          if (!opened.has(id)) toggle(id, true)
          else list.setActive(rows[rows.findIndex((row) => row.id === id) + 1]?.id ?? id, true)
        }
        if (key === 'ArrowLeft') {
          if (opened.has(id)) toggle(id, false)
          else if (parent) list.setActive(parent, true)
        }
        return true
      }
    }
  )
  // Only what the user selected, and not the first row, says where something new goes.
  const active = list.selected.at(-1)
  const near = active
    ? isFolderId(active)
      ? active
      : library.connections.find(({ id }) => id === active)?.folder
    : undefined
  /** What makes a folder, or the top level, take what is dragged onto it. */
  const drop = (to?: string): React.HTMLAttributes<HTMLElement> => ({
    onDragOver: (event) => {
      event.stopPropagation()
      if (refuseMove(library, list.targets, to)) return setOver(undefined)
      event.preventDefault()
      setOver(to ?? 'top')
    },
    onDragLeave: () => setOver(undefined),
    onDrop: (event) => {
      event.preventDefault()
      event.stopPropagation()
      setOver(undefined)
      change({ type: 'move', ids: list.targets, to })
      say(`Moved ${describeSelection(library, list.targets)}.`)
    }
  })
  const resize = (next: number): void => setWidth(Math.max(14, Math.min(36, next)))
  const isEmpty = !library.connections.length && !library.folders.length

  return (
    <aside
      className={styles.side}
      aria-label="Library"
      style={{ '--width': `${width}rem` } as React.CSSProperties}
    >
      <div
        className={styles.edge}
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the library"
        aria-valuenow={width}
        aria-valuemin={14}
        aria-valuemax={36}
        tabIndex={0}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event.clientX / 16)
        }}
        onKeyDown={({ key }) => {
          if (key === 'ArrowLeft') resize(width - 1)
          if (key === 'ArrowRight') resize(width + 1)
        }}
      />
      <header className={styles.sideHeader}>
        <h2 className={styles.title}>Library</h2>
        <button onClick={() => show({ kind: 'edit', draft: blank(found ? undefined : near) })}>
          New
        </button>
        <button
          onClick={() => show({ kind: 'folder', folder: { id: '', name: '', parent: near } })}
        >
          New folder
        </button>
        <button
          className={styles.quiet}
          aria-label="Hide the library"
          title="Ctrl+Shift+L"
          onClick={onHide}
        >
          ×
        </button>
      </header>
      {isEmpty ? (
        <div className={`stack ${styles.empty}`}>
          <p>Nothing is saved yet.</p>
          <p className={styles.hint}>
            Choose New, or connect first and then choose “Save connection” above the terminal.
          </p>
        </div>
      ) : (
        <>
          <div className={styles.searchRow}>
            <input
              id="library-search"
              type="search"
              aria-label="Search the library"
              placeholder="Search"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && text) {
                  event.stopPropagation()
                  setText('')
                }
                if ((event.key === 'ArrowDown' || event.key === 'Enter') && rows[0]) {
                  event.preventDefault()
                  list.setActive(rows[0].id, true)
                }
              }}
            />
            <select
              aria-label="Show only a tag"
              value=""
              onChange={(event) => setTags([...tags, event.target.value])}
            >
              <option value="">Tags</option>
              {tagsOf(library)
                .filter(({ tag }) => !tags.includes(tag))
                .map(({ tag, uses }) => (
                  <option key={tag} value={tag}>
                    {tag} ({uses})
                  </option>
                ))}
            </select>
          </div>
          {tags.length > 0 && (
            <div className={styles.chips}>
              {tags.map((tag) => (
                <button
                  key={tag}
                  className={styles.tag}
                  aria-label={`Stop showing only the tag ${tag}`}
                  onClick={() => setTags(tags.filter((each) => each !== tag))}
                >
                  {tag} ×
                </button>
              ))}
            </div>
          )}
          {found && (
            <p className={styles.count} role="status">
              {found.length ? `${countText(found.length)} found` : 'Nothing matches.'}
            </p>
          )}
          <div
            className={styles.list}
            role={found ? 'listbox' : 'tree'}
            aria-label={found ? 'Results' : 'Connections'}
            aria-multiselectable
            data-over={over === 'top' || undefined}
            {...(found ? {} : drop())}
          >
            {rows.map(({ id, depth }) => {
              const folder = library.folders.find((each) => each.id === id)
              const props = {
                ...list.rowProps(id),
                className: styles.row,
                draggable: true,
                // Dragging something that is not selected drags only that.
                onDragStart: () => {
                  if (!list.selected.includes(id)) list.setActive(id)
                },
                style: { '--depth': depth } as React.CSSProperties
              }
              if (folder) {
                return (
                  <div
                    key={id}
                    {...props}
                    {...drop(id)}
                    data-over={over === id || undefined}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-expanded={opened.has(id)}
                    aria-label={folderLabel(library, id, folder.name)}
                    onDoubleClick={() => toggle(id)}
                  >
                    <span
                      className={styles.twist}
                      data-open={opened.has(id)}
                      onClick={(event) => {
                        event.stopPropagation()
                        toggle(id)
                      }}
                    />
                    <span className={styles.name}>{folder.name}</span>
                    <span className={styles.hint}>{allIn(library, id).length}</span>
                  </div>
                )
              }
              const connection = library.connections.find((each) => each.id === id)!
              return (
                <div
                  key={id}
                  {...props}
                  role={found ? 'option' : 'treeitem'}
                  aria-level={found ? undefined : depth + 1}
                  aria-label={describeRow(library, connection, !!found)}
                >
                  <ConnectionRow connection={connection} showsFolder={!!found} />
                </div>
              )
            })}
          </div>
        </>
      )}
      <UndoBar selected={list.selected} />
    </aside>
  )
}

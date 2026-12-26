// PROTOTYPE. C: one field over the window finds a connection or connects to an address. Nothing stays on screen.
import { useState } from 'react'
import type { SessionKind } from '../../../shared/session'
import { kindNames } from '../session/words'
import { useLibrary } from './context'
import { folderLabel, Modal } from './dialogs'
import { allIn, blank, countText, directlyIn, foldersIn, isFolderId, pathOf, search } from './model'
import { ConnectionRow, describeRow, UndoBar } from './parts'
import styles from './prototype.module.css'

export function Finder(props: {
  onClose: () => void
  onConnect: (kind: SessionKind, address: string) => void
}): React.JSX.Element {
  const { onClose, onConnect } = props
  const { library, open, show } = useLibrary()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Exclude<SessionKind, 'serial'>>('ssh')
  const [folder, setFolder] = useState<string>()
  const [at, setAt] = useState(0)
  const [chosen, setChosen] = useState<string[]>([])
  const typed = text.trim()
  const among = folder ? allIn(library, folder) : library.connections
  const matches = typed ? search(library, typed, among).slice(0, 100) : directlyIn(library, folder)
  const rows = [
    // An address first, so that Enter always connects to what was typed.
    ...(typed && !/\s/.test(typed) ? ['connect'] : []),
    ...(typed ? [] : foldersIn(library, folder).map(({ id }) => id)),
    ...matches.map(({ id }) => id)
  ]
  const active = rows[Math.min(at, rows.length - 1)]
  const targets = chosen.length ? chosen : active && active !== 'connect' ? [active] : []

  const go = (to?: string): void => {
    setFolder(to)
    setText('')
    setAt(0)
  }
  const run = (id: string, event: { ctrlKey: boolean; shiftKey: boolean }): void => {
    if (id === 'connect') {
      onClose()
      return void setTimeout(() => onConnect(kind, typed))
    }
    if (isFolderId(id) && !chosen.length) return go(id)
    onClose()
    const ids = chosen.length ? chosen : [id]
    const where = event.ctrlKey ? (event.shiftKey ? 'column' : 'row') : 'tab'
    setTimeout(() => open(ids, where))
  }
  const toggle = (id?: string): void => {
    if (!id || id === 'connect') return
    setChosen(chosen.includes(id) ? chosen.filter((each) => each !== id) : [...chosen, id])
  }
  const edit = (): void => {
    const draft = library.connections.find(({ id }) => id === active)
    const found = library.folders.find(({ id }) => id === active)
    if (!draft && !found) return
    onClose()
    if (draft) setTimeout(() => show({ kind: 'edit', draft }))
    else if (found) setTimeout(() => show({ kind: 'folder', folder: found }))
  }

  return (
    <Modal title="Find or connect" place="top" hidesTitle onClose={onClose}>
      <div className={styles.finder}>
        {folder && (
          <p className={styles.crumbs}>
            <button className={styles.quiet} onClick={() => go()}>
              Library
            </button>
            {pathOf(library, folder).map(({ id, name }) => (
              <button key={id} className={styles.quiet} onClick={() => go(id)}>
                / {name}
              </button>
            ))}
          </p>
        )}
        <div className={styles.searchRow}>
          <input
            data-first
            className={styles.finderField}
            role="combobox"
            aria-label="Find a connection, or type an address"
            aria-expanded
            aria-controls="finder-list"
            aria-activedescendant={active && `finder-${active}`}
            placeholder="Find a connection, or type an address"
            value={text}
            spellCheck={false}
            onChange={(event) => {
              setText(event.target.value)
              setAt(0)
            }}
            onKeyDown={(event) => {
              const { key, ctrlKey, shiftKey } = event
              const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[key]
              if (step) {
                event.preventDefault()
                const next = Math.max(0, Math.min(rows.length - 1, at + step))
                if (shiftKey) {
                  setChosen([
                    ...new Set(
                      [...chosen, active, rows[next]].filter((id) => id && id !== 'connect')
                    )
                  ])
                }
                setAt(next)
                document
                  .getElementById(`finder-${rows[next]}`)
                  ?.scrollIntoView({ block: 'nearest' })
              }
              if (key === 'Enter' && active) {
                event.preventDefault()
                run(active, { ctrlKey, shiftKey })
              }
              if (key === ' ' && ctrlKey) {
                event.preventDefault()
                toggle(active)
              }
              if (key === 'Backspace' && !text && folder) {
                event.preventDefault()
                go(pathOf(library, folder).at(-2)?.id)
              }
              if (key === 'F2') edit()
              if (key === 'Delete' && !text && targets.length)
                show({ kind: 'delete', ids: targets })
            }}
          />
        </div>
        <div
          id="finder-list"
          className={styles.list}
          role="listbox"
          aria-label="Results"
          aria-multiselectable
        >
          {rows.map((id, index) => {
            const common = {
              id: `finder-${id}`,
              role: 'option',
              'data-active': index === at || undefined,
              'aria-selected': chosen.includes(id) || (!chosen.length && index === at),
              className: styles.row,
              onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
              onClick: (event: React.MouseEvent) => (event.shiftKey ? toggle(id) : run(id, event)),
              onContextMenu: (event: React.MouseEvent) => {
                event.preventDefault()
                if (id === 'connect') return
                const ids = chosen.includes(id) ? chosen : [id]
                show({ kind: 'menu', ids, x: event.clientX, y: event.clientY })
              }
            }
            if (id === 'connect') {
              return (
                <div
                  key={id}
                  {...common}
                  aria-label={`Connect to ${typed} over ${kindNames[kind]}`}
                >
                  <span className={styles.name}>Connect to {typed}</span>
                  <select
                    aria-label="Kind of session"
                    value={kind}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => setKind(event.target.value as 'ssh' | 'telnet')}
                  >
                    <option value="ssh">SSH</option>
                    <option value="telnet">Telnet</option>
                  </select>
                </div>
              )
            }
            const found = library.folders.find((each) => each.id === id)
            if (found) {
              return (
                <div key={id} {...common} aria-label={folderLabel(library, id, found.name)}>
                  <span className={styles.name}>{found.name} /</span>
                  <span className={styles.hint}>{allIn(library, id).length}</span>
                </div>
              )
            }
            const connection = library.connections.find((each) => each.id === id)!
            return (
              <div key={id} {...common} aria-label={describeRow(library, connection, !!typed)}>
                {chosen.length > 0 && (
                  <span className={styles.tick}>{chosen.includes(id) && '✓'}</span>
                )}
                <ConnectionRow connection={connection} showsFolder={!!typed} />
              </div>
            )
          })}
          {!rows.length && (
            <p className={styles.empty}>
              {typed ? 'Nothing matches.' : 'Nothing is saved yet. Type an address to connect.'}
            </p>
          )}
        </div>
        <UndoBar selected={chosen} />
        <footer className={styles.finderFoot}>
          <span className={styles.hint}>
            Enter opens · Ctrl+Enter in a pane · Ctrl+Space selects · F2 edits · Escape closes
          </span>
          {typed && <span className={styles.hint}>{countText(matches.length)}</span>}
          <button
            onClick={() => {
              onClose()
              setTimeout(() => show({ kind: 'edit', draft: { ...blank(folder), host: typed } }))
            }}
          >
            New connection
          </button>
          <button
            onClick={() => show({ kind: 'folder', folder: { id: '', name: '', parent: folder } })}
          >
            New folder
          </button>
        </footer>
      </div>
    </Modal>
  )
}

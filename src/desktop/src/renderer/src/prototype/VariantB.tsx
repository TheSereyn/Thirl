// PROTOTYPE. B: the library is a page that fills every new tab and pane. Folders and tags, a table, and the
// editor beside it.
import { useContext, useRef, useState } from 'react'
import { usePaneFocus } from '../pane/paneFocus'
import { QuickConnect } from '../session/QuickConnect'
import { EngineNotice } from '../engine/EngineNotice'
import { kindNames } from '../session/words'
import { useLibrary, useSelection } from './context'
import { Editor, editorTitle, FolderSelect } from './dialogs'
import { noSuggestions, PaneExtras, type StartPageProps } from './extras'
import {
  addressOf,
  allIn,
  blank,
  countText,
  foldersIn,
  pathText,
  search,
  sorted,
  tagsOf,
  titleOf
} from './model'
import { describeRow, Running, UndoBar } from './parts'
import styles from './prototype.module.css'

export function LibraryPage(props: StartPageProps): React.JSX.Element {
  const { pane, engine, view, problem, onConnect } = props
  const { library, show, dialog } = useLibrary()
  const [folder, setFolder] = useState<string>()
  const [tag, setTag] = useState<string>()
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)
  usePaneFocus(field)
  const extras = useContext(PaneExtras)

  const isKnown = library.folders.some(({ id }) => id === folder)
  const inFolder = folder && isKnown ? sorted(allIn(library, folder)) : library.connections
  const tagged = tag ? inFolder.filter(({ tags }) => tags.includes(tag)) : inFolder
  const found = search(library, text, tagged)
  const list = useSelection(
    found.map(({ id }) => id),
    (id) => titleOf(library.connections.find((each) => each.id === id)!),
    {
      prefix: `${pane}-`,
      pane,
      onKey: ({ key }, id) => {
        if (key !== 'F2') return false
        show({ kind: 'edit', draft: library.connections.find((each) => each.id === id)! })
        return true
      }
    }
  )
  const isEmpty = !library.connections.length && !library.folders.length
  const editing = dialog?.kind === 'edit' && !dialog.pane ? dialog : undefined

  const folderTree = (parent?: string, depth = 0): React.JSX.Element[] =>
    foldersIn(library, parent).flatMap(({ id, name }) => [
      <button
        key={id}
        className={styles.place}
        style={{ '--depth': depth } as React.CSSProperties}
        aria-current={folder === id}
        onClick={() => setFolder(folder === id ? undefined : id)}
        onContextMenu={(event) => {
          event.preventDefault()
          show({ kind: 'menu', ids: [id], pane, x: event.clientX, y: event.clientY })
        }}
      >
        <span className={styles.name}>{name}</span>
        <span className={styles.hint}>{allIn(library, id).length}</span>
      </button>,
      ...(depth < 1 || folder === id ? folderTree(id, depth + 1) : [])
    ])

  return (
    <div className={styles.page}>
      <div className={styles.pageConnect}>
        <PaneExtras value={{ ...extras, useSuggestions: noSuggestions }}>
          <QuickConnect
            ready={engine.state === 'running'}
            destination={view}
            problem={problem}
            autoFocus={isEmpty}
            onConnect={onConnect}
          />
        </PaneExtras>
        {engine.state !== 'running' && <EngineNotice status={engine} />}
      </div>
      <div className={styles.columns}>
        {!isEmpty && (
          <nav className={styles.places} aria-label="Folders and tags">
            <button
              className={styles.place}
              aria-current={!folder && !tag}
              onClick={() => {
                setFolder(undefined)
                setTag(undefined)
              }}
            >
              <span className={styles.name}>All connections</span>
              <span className={styles.hint}>{library.connections.length}</span>
            </button>
            <h3>Folders</h3>
            {folderTree()}
            <button
              className={styles.place}
              onClick={() => show({ kind: 'folder', folder: { id: '', name: '', parent: folder } })}
            >
              + New folder
            </button>
            <h3>Tags</h3>
            {tagsOf(library).map((each) => (
              <button
                key={each.tag}
                className={styles.place}
                aria-pressed={tag === each.tag}
                onClick={() => setTag(tag === each.tag ? undefined : each.tag)}
              >
                <span className={styles.name}>{each.tag}</span>
                <span className={styles.hint}>{each.uses}</span>
              </button>
            ))}
          </nav>
        )}
        <section className={styles.table} aria-label="Library">
          <div className={styles.searchRow}>
            {isEmpty ? (
              <h2 className={styles.title}>Library</h2>
            ) : (
              <>
                <div className={styles.narrowOnly}>
                  <FolderSelect
                    label="Folder"
                    none="All connections"
                    value={folder}
                    onChange={setFolder}
                  />
                </div>
                <input
                  ref={field}
                  type="search"
                  aria-label="Search the library"
                  placeholder={
                    folder && isKnown
                      ? `Search in ${pathText(library, folder)}`
                      : 'Search the library'
                  }
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.key === 'ArrowDown' || event.key === 'Enter') && found[0]) {
                      event.preventDefault()
                      list.setActive(found[0].id, true)
                    }
                  }}
                />
              </>
            )}
            <button
              onClick={() => show({ kind: 'edit', draft: blank(isKnown ? folder : undefined) })}
            >
              New connection
            </button>
          </div>
          {isEmpty ? (
            <div className={`stack ${styles.empty}`}>
              <p>Nothing is saved yet. Connections that you save appear here, in every new tab.</p>
              <p className={styles.hint}>
                Choose New connection, or connect above and then choose “Save connection”.
              </p>
            </div>
          ) : (
            <>
              <p className={styles.count} role="status">
                {found.length ? countText(found.length) : 'Nothing matches.'}
              </p>
              <div
                className={styles.list}
                role="grid"
                aria-label="Connections"
                aria-multiselectable
              >
                <div className={styles.tableHead} role="row">
                  {['Name', 'Address', 'Type', 'Tags', 'Folder'].map((name) => (
                    <span key={name} role="columnheader">
                      {name}
                    </span>
                  ))}
                </div>
                {found.map((connection) => (
                  <div
                    key={connection.id}
                    {...list.rowProps(connection.id)}
                    role="row"
                    aria-label={describeRow(library, connection, true)}
                    className={styles.tableRow}
                  >
                    <span role="gridcell" className={styles.name}>
                      {titleOf(connection)} <Running connection={connection} />
                    </span>
                    <span role="gridcell">{addressOf(connection)}</span>
                    <span role="gridcell">{kindNames[connection.kind]}</span>
                    <span role="gridcell">{connection.tags.join(', ')}</span>
                    <span role="gridcell">{pathText(library, connection.folder)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          <UndoBar selected={list.selected} pane={pane} />
        </section>
        {editing && (
          <aside className={styles.detailPane} aria-label={editorTitle(editing)}>
            <h2 className={styles.title}>{editorTitle(editing)}</h2>
            <Editor key={editing.draft.id} draft={editing.draft} onDone={() => show(undefined)} />
          </aside>
        )}
      </div>
    </div>
  )
}

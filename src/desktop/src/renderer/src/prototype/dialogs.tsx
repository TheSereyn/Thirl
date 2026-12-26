// PROTOTYPE. The editor, and the questions that every variant asks.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { SessionKind } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SelectField } from '../controls/SelectField'
import { LineFields } from '../session/LineFields'
import { kindNames } from '../session/words'
import { useLibrary, type Dialog } from './context'
import {
  addressOf,
  allIn,
  blank,
  countText,
  defaultPorts,
  describeSelection,
  foldersIn,
  isFolderId,
  newId,
  pathOf,
  pathText,
  refuseMove,
  resolve,
  same,
  tagsOf,
  titleOf,
  type Connection,
  type Library
} from './model'
import styles from './prototype.module.css'

export function Modal(props: {
  title: string
  place?: 'side' | 'centre' | 'top'
  hidesTitle?: boolean
  onClose: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const { title, place = 'centre', hidesTitle, onClose, children } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    const first = element.querySelector<HTMLElement>('[data-first]')
    first?.focus()
    if (first instanceof HTMLInputElement) first.select()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.modal}
      data-place={place}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        if (place === 'top' && event.target === dialog.current) onClose()
      }}
    >
      <h2 id={id} className={hidesTitle ? 'visually-hidden' : styles.title}>
        {title}
      </h2>
      {children}
    </dialog>
  )
}

/** Every folder with its path, because two folders in different places can have the same name. */
function folderOptions(library: Library, parent?: string): React.JSX.Element[] {
  return foldersIn(library, parent).flatMap(({ id }) => [
    <option key={id} value={id}>
      {pathText(library, id)}
    </option>,
    ...folderOptions(library, id)
  ])
}

export function FolderSelect(props: {
  label: string
  value?: string
  none?: string
  onChange: (folder?: string) => void
}): React.JSX.Element {
  const { library } = useLibrary()
  return (
    <SelectField
      label={props.label}
      value={props.value ?? ''}
      onChange={(event) => props.onChange(event.target.value || undefined)}
    >
      <option value="">{props.none ?? 'No folder (top level)'}</option>
      {folderOptions(library)}
    </SelectField>
  )
}

function TagField(props: {
  tags: string[]
  onChange: (tags: string[]) => void
}): React.JSX.Element {
  const { tags, onChange } = props
  const { library } = useLibrary()
  const [text, setText] = useState('')
  const id = useId()
  const add = (): void => {
    const tag = text.trim()
    const known = tagsOf(library).find((each) => same(each.tag, tag))?.tag ?? tag
    if (tag && !tags.some((each) => same(each, tag))) onChange([...tags, known])
    setText('')
  }
  return (
    <div className={styles.field}>
      <label htmlFor={id}>Tags</label>
      <div className={styles.tagField}>
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            className={styles.tag}
            aria-label={`Remove the tag ${tag}`}
            onClick={() => onChange(tags.filter((each) => each !== tag))}
          >
            {tag} ×
          </button>
        ))}
        <input
          id={id}
          list={`${id}-known`}
          value={text}
          placeholder={tags.length ? '' : 'Type a tag, then Enter'}
          maxLength={100}
          onChange={(event) => setText(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if ((event.key === 'Enter' && text.trim()) || event.key === ',') {
              event.preventDefault()
              add()
            }
            if (event.key === 'Backspace' && !text) onChange(tags.slice(0, -1))
          }}
        />
        <datalist id={`${id}-known`}>
          {tagsOf(library).map(({ tag }) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
      </div>
    </div>
  )
}

/** The fields of a connection. Each variant puts them somewhere else. */
export function Editor(props: {
  draft: Connection
  pane?: string
  onDone: () => void
}): React.JSX.Element {
  const { draft, pane, onDone } = props
  const { library, save, open } = useLibrary()
  const [now, setNow] = useState(draft)
  const [isLeaving, setLeaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  // An editor in the page gets the focus as well. A dialog does this by itself.
  useLayoutEffect(() => {
    const first = form.current?.querySelector<HTMLInputElement>('[data-first]')
    first?.focus()
    first?.select()
  }, [])
  const set = (change: Partial<Connection>): void => setNow((last) => ({ ...last, ...change }))
  const { kind } = now
  const twin = library.connections.find(
    (each) =>
      each.id !== now.id && now.host && each.kind === kind && same(addressOf(each), addressOf(now))
  )
  const isChanged = JSON.stringify(now) !== JSON.stringify(draft)

  const store = (opens: boolean): void => {
    if (!form.current?.reportValidity()) return
    const made = { ...now, name: now.name.trim(), host: now.host.trim(), id: now.id || newId('c') }
    if (kind !== 'ssh') made.username = ''
    save(made, pane)
    onDone()
    if (opens) setTimeout(() => open([made.id]))
  }
  const leave = (): void => (isChanged && !isLeaving ? setLeaving(true) : onDone())

  return (
    <form
      ref={form}
      className={`stack ${styles.editor}`}
      onSubmit={(event) => {
        event.preventDefault()
        store(false)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        if (isLeaving) setLeaving(false)
        else leave()
      }}
    >
      <div className={styles.kinds} role="radiogroup" aria-label="Type">
        {Object.entries(kindNames).map(([value, name]) => (
          <label key={value}>
            <input
              type="radio"
              name="kind"
              checked={kind === value}
              onChange={() => {
                const next = value as SessionKind
                const isDefault = now.port === defaultPorts[kind]
                set({ kind: next, port: isDefault || !now.port ? defaultPorts[next] : now.port })
              }}
            />
            {name}
          </label>
        ))}
      </div>
      {kind === 'serial' ? (
        <>
          <label className={styles.field}>
            Serial port
            <input
              data-first={!draft.host || undefined}
              value={now.host}
              list="ports"
              required
              onChange={(event) => set({ host: event.target.value })}
            />
            <datalist id="ports">
              {['/dev/ttyUSB0', '/dev/ttyUSB1', '/dev/ttyACM0'].map((port) => (
                <option key={port} value={port} />
              ))}
            </datalist>
          </label>
          <div>
            <LineFields line={now.line} onChange={(line) => set({ line })} />
          </div>
        </>
      ) : (
        <>
          <div className={styles.hostRow}>
            <label className={styles.field}>
              Host
              <input
                data-first={!draft.host || undefined}
                value={now.host}
                required
                spellCheck={false}
                onChange={(event) => set({ host: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              Port
              <input
                type="number"
                min={1}
                max={65535}
                required
                value={now.port || ''}
                onChange={(event) => set({ port: Number(event.target.value) })}
              />
            </label>
          </div>
          {kind === 'ssh' && (
            <label className={styles.field}>
              Username
              <input
                value={now.username}
                placeholder="Asks each time"
                spellCheck={false}
                onChange={(event) => set({ username: event.target.value })}
              />
            </label>
          )}
          {kind === 'telnet' && (
            <p className={styles.hint}>Telnet is not encrypted. Anybody on the way can read it.</p>
          )}
        </>
      )}
      <label className={styles.field}>
        Name
        <input
          data-first={draft.host ? true : undefined}
          value={now.name}
          maxLength={100}
          placeholder={addressOf(now) || 'Shows the address'}
          onChange={(event) => set({ name: event.target.value })}
        />
      </label>
      <FolderSelect label="Folder" value={now.folder} onChange={(folder) => set({ folder })} />
      <TagField tags={now.tags} onChange={(tags) => set({ tags })} />
      <label className={styles.field}>
        Notes
        <textarea
          rows={3}
          maxLength={10000}
          value={now.notes}
          onChange={(event) => set({ notes: event.target.value })}
        />
        <span className={styles.hint}>Notes are not encrypted. Do not put passwords here.</span>
      </label>
      {twin && (
        <p className={styles.notice} role="status">
          “{titleOf(twin)}” has the same address. You can still save this one.
        </p>
      )}
      {isLeaving ? (
        <div className={styles.notice} role="alertdialog" aria-label="Discard your changes?">
          <p>Discard your changes?</p>
          <div className="cluster">
            <button
              type="button"
              ref={(button) => button?.focus()}
              onClick={() => setLeaving(false)}
            >
              Keep editing
            </button>
            <button type="button" onClick={onDone}>
              Discard
            </button>
          </div>
        </div>
      ) : (
        <div className="cluster">
          <PrimaryButton>Save</PrimaryButton>
          {!pane && (
            <button type="button" onClick={() => store(true)}>
              Save and open
            </button>
          )}
          <button type="button" onClick={leave}>
            Cancel
          </button>
        </div>
      )}
    </form>
  )
}

export function editorTitle({ draft, pane }: { draft: Connection; pane?: string }): string {
  if (pane) return 'Save this session as a connection'
  return draft.id ? `Edit ${titleOf(draft)}` : 'New connection'
}

/** Everything that opens over the window. The variant says where the editor goes, or shows it itself. */
export function Dialogs({ editor }: { editor: 'side' | 'centre' | 'inline' }): React.ReactNode {
  const { dialog, show } = useLibrary()
  const close = (): void => show(undefined)
  if (!dialog) return null
  switch (dialog.kind) {
    case 'edit':
      // An inline editor has no place while the user works in a terminal.
      return editor === 'inline' && !dialog.pane ? null : (
        <Modal
          key={dialog.draft.id}
          title={editorTitle(dialog)}
          place={editor === 'centre' ? 'centre' : 'side'}
          onClose={close}
        >
          <Editor draft={dialog.draft} pane={dialog.pane} onDone={close} />
        </Modal>
      )
    case 'folder':
      return <FolderDialog dialog={dialog} onClose={close} />
    case 'move':
      return <MoveDialog ids={dialog.ids} onClose={close} />
    case 'tag':
      return <TagDialog ids={dialog.ids} onClose={close} />
    case 'delete':
      return <DeleteDialog ids={dialog.ids} onClose={close} />
    case 'openMany':
      return <OpenMany dialog={dialog} onClose={close} />
    case 'menu':
      return <ContextMenu dialog={dialog} />
  }
}

function FolderDialog(props: {
  dialog: Extract<Dialog, { kind: 'folder' }>
  onClose: () => void
}): React.JSX.Element {
  const { folder } = props.dialog
  const { library, change, say } = useLibrary()
  const [name, setName] = useState(folder.name)
  const [parent, setParent] = useState(folder.parent)
  const problem =
    foldersIn(library, parent).some(
      (each) => each.id !== folder.id && same(each.name, name.trim())
    ) && 'There is a folder with that name there already.'
  const isTooDeep = pathOf(library, parent).length >= 10 && 'Folders can be 10 deep.'
  return (
    <Modal title={folder.id ? 'Rename folder' : 'New folder'} onClose={props.onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (problem || isTooDeep || !name.trim()) return
          change({
            type: 'saveFolder',
            folder: { id: folder.id || newId('f'), name: name.trim(), parent }
          })
          say(`Saved the folder ${name.trim()}.`)
          props.onClose()
        }}
      >
        <label className={styles.field}>
          Name
          <input
            data-first
            value={name}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!folder.id && <FolderSelect label="In" value={parent} onChange={setParent} />}
        {(problem || isTooDeep) && (
          <p className={styles.problem} role="alert">
            {problem || isTooDeep}
          </p>
        )}
        <div className="cluster">
          <PrimaryButton>Save</PrimaryButton>
          <button type="button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

function MoveDialog({ ids, onClose }: { ids: string[]; onClose: () => void }): React.JSX.Element {
  const { library, change, say } = useLibrary()
  const [to, setTo] = useState<string>()
  const problem = refuseMove(library, ids, to)
  return (
    <Modal title={`Move ${describeSelection(library, ids)}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (problem) return
          change({ type: 'move', ids, to })
          say(`Moved ${describeSelection(library, ids)}.`)
          onClose()
        }}
      >
        <FolderSelect label="To" value={to} onChange={setTo} />
        {problem && (
          <p className={styles.problem} role="alert">
            {problem}
          </p>
        )}
        <div className="cluster">
          <PrimaryButton>Move</PrimaryButton>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

function TagDialog({ ids, onClose }: { ids: string[]; onClose: () => void }): React.JSX.Element {
  const { library, change, say } = useLibrary()
  const chosen = resolve(library, ids)
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const [added, setAdded] = useState<string[]>([])
  const uses = (tag: string): number => chosen.filter(({ tags }) => tags.includes(tag)).length
  return (
    <Modal title={`Tags of ${countText(chosen.length)}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          const names = Object.keys(marks)
          const add = [...added, ...names.filter((tag) => marks[tag])]
          change({ type: 'tag', ids, add, remove: names.filter((tag) => !marks[tag]) })
          say(`Changed the tags of ${countText(chosen.length)}.`)
          onClose()
        }}
      >
        <TagField tags={added} onChange={setAdded} />
        <fieldset className={styles.checks}>
          <legend>Tags in use. Those that you leave alone stay as they are.</legend>
          {tagsOf(library).map(({ tag }) => {
            const count = uses(tag)
            const isMixed = !(tag in marks) && count > 0 && count < chosen.length
            return (
              <label key={tag}>
                <input
                  type="checkbox"
                  checked={marks[tag] ?? count === chosen.length}
                  ref={(box) => {
                    if (box) box.indeterminate = isMixed
                  }}
                  onChange={(event) => setMarks({ ...marks, [tag]: event.target.checked })}
                />
                {tag}
                {isMixed && <span className={styles.hint}>on {count}</span>}
              </label>
            )
          })}
        </fieldset>
        <div className="cluster">
          <PrimaryButton>Save</PrimaryButton>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

function DeleteDialog({ ids, onClose }: { ids: string[]; onClose: () => void }): React.JSX.Element {
  const { library, change, running } = useLibrary()
  const chosen = resolve(library, ids)
  const live = chosen.reduce((sum, { id }) => sum + (running.get(id) ?? 0), 0)
  return (
    <Modal title={`Delete ${describeSelection(library, ids)}?`} onClose={onClose}>
      <p>
        {ids.some(isFolderId)
          ? `This deletes ${countText(chosen.length)}, including those in its subfolders. `
          : ''}
        You can undo this until the next deletion, or until you close Thirl.
      </p>
      {live > 0 && <p>The sessions that are running go on.</p>}
      <div className="cluster">
        <button data-first onClick={onClose}>
          Keep
        </button>
        <button
          className={styles.danger}
          onClick={() => {
            change({ type: 'delete', ids })
            onClose()
          }}
        >
          Delete
        </button>
      </div>
    </Modal>
  )
}

function OpenMany(props: {
  dialog: Extract<Dialog, { kind: 'openMany' }>
  onClose: () => void
}): React.JSX.Element {
  const { library, open } = useLibrary()
  const { ids, pane } = props.dialog
  const { length } = resolve(library, ids)
  return (
    <Modal title={`Open ${length} sessions?`} onClose={props.onClose}>
      <p>Each gets a tab of its own.</p>
      <div className="cluster">
        <button
          data-first
          onClick={() => {
            props.onClose()
            // The dialog has to be gone before a terminal can take the focus.
            setTimeout(() => open(ids, undefined, pane ?? ''))
          }}
        >
          Open {length} tabs
        </button>
        <button onClick={props.onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

interface Action {
  name: string
  keys?: string
  run: () => void
}

/** What can be done with a selection. A line goes before each undefined. */
export function useActions(ids: string[], pane?: string): (Action | undefined)[] {
  const { library, open, show } = useLibrary()
  const chosen = resolve(library, ids)
  const single = ids.length === 1
  const connection = single ? library.connections.find(({ id }) => id === ids[0]) : undefined
  const folder = single ? library.folders.find(({ id }) => id === ids[0]) : undefined
  return [
    ...(connection
      ? [
          { name: 'Open in a new tab', keys: 'Enter', run: () => open(ids, 'tab', pane) },
          { name: 'Open in a pane to the right', keys: 'Ctrl+Enter', run: () => open(ids, 'row') },
          {
            name: 'Open in a pane below',
            keys: 'Ctrl+Shift+Enter',
            run: () => open(ids, 'column')
          },
          undefined,
          { name: 'Edit', keys: 'F2', run: () => show({ kind: 'edit', draft: connection }) },
          {
            name: 'Duplicate',
            run: () => {
              const name = connection.name && `${connection.name} copy`
              show({ kind: 'edit', draft: { ...connection, id: '', name } })
            }
          }
        ]
      : chosen.length > 0
        ? [
            { name: `Open ${countText(chosen.length)}`, run: () => open(ids, 'tab', pane) },
            undefined
          ]
        : []),
    ...(folder
      ? [
          {
            name: 'New connection here',
            run: () => show({ kind: 'edit', draft: blank(folder.id) })
          },
          {
            name: 'New folder here',
            run: () => show({ kind: 'folder', folder: { id: '', name: '', parent: folder.id } })
          },
          { name: 'Rename', keys: 'F2', run: () => show({ kind: 'folder', folder }) }
        ]
      : []),
    { name: 'Move…', run: () => show({ kind: 'move', ids }) },
    ...(chosen.length ? [{ name: 'Tags…', run: () => show({ kind: 'tag', ids }) }] : []),
    undefined,
    { name: 'Delete', keys: 'Delete', run: () => show({ kind: 'delete', ids }) }
  ]
}

function ContextMenu({ dialog }: { dialog: Extract<Dialog, { kind: 'menu' }> }): React.JSX.Element {
  const { ids, pane, x, y } = dialog
  const { show, library } = useLibrary()
  const actions = useActions(ids, pane)
  const menu = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = menu.current!
    element.showModal()
    const { width, height } = element.getBoundingClientRect()
    element.style.setProperty('--x', `${Math.min(x, innerWidth - width - 8)}px`)
    element.style.setProperty('--y', `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`)
    element.querySelector('button')?.focus()
    return () => element.close()
  }, [x, y])
  return (
    <dialog
      ref={menu}
      className={styles.menu}
      aria-label={`Actions for ${describeSelection(library, ids)}`}
      onCancel={(event) => {
        event.preventDefault()
        show(undefined)
      }}
      onMouseDown={(event) => event.target === menu.current && show(undefined)}
      onKeyDown={(event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        const items = [...menu.current!.querySelectorAll('button')]
        const index = items.indexOf(document.activeElement as HTMLButtonElement) + step
        items.at(index % items.length)?.focus()
      }}
    >
      <div role="menu">
        {actions.map((action, index) =>
          action ? (
            <button
              key={action.name}
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                show(undefined)
                setTimeout(action.run)
              }}
            >
              {action.name}
              <kbd>{action.keys}</kbd>
            </button>
          ) : (
            <hr key={index} />
          )
        )}
      </div>
    </dialog>
  )
}

/** The words for a folder's row. */
export function folderLabel(library: Library, id: string, name: string): string {
  return `${name}, folder, ${countText(allIn(library, id).length)}`
}

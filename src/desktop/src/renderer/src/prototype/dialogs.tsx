// PROTOTYPE. The editor, and the questions that every variant asks.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SelectField } from '../controls/SelectField'
import { useLibrary, type Dialog } from './context'
import {
  allIn,
  blank,
  countText,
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

export function TagField(props: {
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

/** Everything that opens over the window. */
export function Dialogs(): React.ReactNode {
  const { dialog, show } = useLibrary()
  const close = (): void => show(undefined)
  if (!dialog) return null
  switch (dialog.kind) {
    case 'edit':
      return null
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

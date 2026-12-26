// PROTOTYPE. The editor of a connection, in a tab of its own.
import { useEffect, useId, useRef, useState } from 'react'
import type { SessionKind } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { PaneTurn, usePaneFocus } from '../pane/paneFocus'
import { LineFields } from '../session/LineFields'
import { kindNames } from '../session/words'
import type { Editing, WorkspaceAction } from '../workspace/workspace'
import { useLibrary } from './context'
import { FolderSelect, TagField } from './dialogs'
import { addressOf, defaultPorts, newId, same, titleOf, type Connection } from './model'
import styles from './prototype.module.css'

interface EditorTabProps {
  tab: string
  editing: Editing
  turn: number
  /** The user is closing the tab, with changes that are not saved. */
  isClosing: boolean
  dispatch: (action: WorkspaceAction) => void
}

export function EditorTab(props: EditorTabProps): React.JSX.Element {
  return (
    <PaneTurn value={props.turn}>
      <Editor {...props} />
    </PaneTurn>
  )
}

function Editor({ tab, editing, isClosing, dispatch }: EditorTabProps): React.JSX.Element {
  const { draft, pane } = editing
  const { library, save, open } = useLibrary()
  const [now, setNow] = useState(draft)
  const form = useRef<HTMLFormElement>(null)
  const host = useRef<HTMLInputElement>(null)
  const name = useRef<HTMLInputElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const id = useId()
  // A new connection needs its host first. Of any other, the name is the first field.
  usePaneFocus(isClosing ? keep : draft.host ? name : host, isClosing)
  const set = (change: Partial<Connection>): void => setNow((last) => ({ ...last, ...change }))
  const { kind } = now
  const twin = library.connections.find(
    (each) =>
      each.id !== now.id && now.host && each.kind === kind && same(addressOf(each), addressOf(now))
  )
  const isChanged = JSON.stringify(now) !== JSON.stringify(draft)
  useEffect(() => dispatch({ type: 'edited', tab, isChanged }), [dispatch, tab, isChanged])

  const store = (connects: boolean): void => {
    if (!form.current?.reportValidity()) return
    const made = { ...now, name: now.name.trim(), host: now.host.trim(), id: now.id || newId('c') }
    if (kind !== 'ssh') made.username = ''
    save(made, pane)
    dispatch({ type: 'endEdit', tab })
    if (connects) setTimeout(() => open([made.id]))
  }
  const title = pane
    ? 'Save this session as a connection'
    : draft.id
      ? titleOf(draft)
      : 'New connection'

  return (
    <div className={styles.editorTab}>
      <form
        ref={form}
        className={`stack ${styles.editor}`}
        aria-labelledby={id}
        onSubmit={(event) => {
          event.preventDefault()
          store(!pane)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          dispatch(isClosing ? { type: 'keep', tab } : { type: 'closeTab', tab })
        }}
      >
        <div className={styles.editorTitle}>
          <h2 id={id} className={styles.title}>
            {title}
          </h2>
          <div className={styles.kinds} role="radiogroup" aria-label="Type">
            {Object.entries(kindNames).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${id}-kind`}
                  checked={kind === value}
                  onChange={() => {
                    const next = value as SessionKind
                    const isDefault = now.port === defaultPorts[kind]
                    set({
                      kind: next,
                      port: isDefault || !now.port ? defaultPorts[next] : now.port
                    })
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        <div className={styles.fields}>
          <label className={styles.field}>
            Name
            <input
              ref={name}
              value={now.name}
              maxLength={100}
              placeholder={addressOf(now) || 'Shows the address'}
              onChange={(event) => set({ name: event.target.value })}
            />
          </label>
          <FolderSelect label="Folder" value={now.folder} onChange={(folder) => set({ folder })} />
          <TagField tags={now.tags} onChange={(tags) => set({ tags })} />
        </div>

        {kind === 'serial' ? (
          <>
            <div className={styles.fields}>
              <label className={styles.field}>
                Serial port
                <input
                  ref={host}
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
            </div>
            <div>
              <LineFields line={now.line} onChange={(line) => set({ line })} />
            </div>
          </>
        ) : (
          <div className={styles.fields}>
            <label className={styles.field}>
              Host
              <input
                ref={host}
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
          </div>
        )}
        {kind === 'telnet' && (
          <p className={styles.hint}>
            Telnet is not encrypted. Anybody on the way to the host can read what you type,
            including passwords.
          </p>
        )}
        <label className={styles.field}>
          Notes
          <textarea
            rows={4}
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
        {isClosing ? (
          <div className={styles.notice} role="alertdialog" aria-label="Discard your changes?">
            <p>Discard your changes?</p>
            <div className="cluster">
              <button ref={keep} type="button" onClick={() => dispatch({ type: 'keep', tab })}>
                Keep editing
              </button>
              <button type="button" onClick={() => dispatch({ type: 'endEdit', tab })}>
                Discard
              </button>
            </div>
          </div>
        ) : (
          <div className="cluster">
            <PrimaryButton>{pane ? 'Save' : 'Save and connect'}</PrimaryButton>
            {!pane && (
              <button type="button" onClick={() => store(false)}>
                Save
              </button>
            )}
            <button type="button" onClick={() => dispatch({ type: 'closeTab', tab })}>
              Cancel
            </button>
          </div>
        )}
      </form>
    </div>
  )
}

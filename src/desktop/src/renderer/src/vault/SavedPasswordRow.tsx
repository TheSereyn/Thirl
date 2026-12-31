import { useEffect, useId, useRef, useState } from 'react'
import type { HostList, SavedHost } from '../../../shared/hosts'
import type { Result } from '../../../shared/result'
import { longestPassword, longestPasswordName, type SavedPassword } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { countOf, titleOf } from '../hosts/words'
import styles from './SavedPasswords.module.css'
import { useVaultChange } from './useVaultChange'
import { describePassword, describeVaultProblem } from './words'

const tasks = { rename: 'Rename', replace: 'Replace', delete: 'Delete' } as const
type Task = keyof typeof tasks

interface SavedPasswordRowProps {
  password: SavedPassword
  /** The hosts that use it. Undefined while they are not known. */
  hosts: SavedHost[] | undefined
  onHosts: (change: Promise<Result<HostList>>) => Promise<Result<HostList>>
  /** It has gone, and so has this row. */
  onDeleted: (text: string) => void
  say: (text: string) => void
}

/** One saved password: what it is called, who uses it, and what the user can do with it. */
export function SavedPasswordRow(props: SavedPasswordRowProps): React.JSX.Element {
  const { password, hosts, onHosts, onDeleted, say } = props
  const { id, name } = password
  const [task, setTask] = useState<Task>()
  const buttons = useRef<HTMLDivElement>(null)

  /** The field that had the focus goes away. */
  const finish = (done?: string): void => {
    if (task) buttons.current?.querySelector<HTMLElement>(`[data-task=${task}]`)?.focus()
    setTask(undefined)
    if (done) say(done)
  }

  const remove = async (): Promise<Result<unknown>> => {
    const result = await onHosts(window.api.vault.deletePassword(id))
    if (!result.ok && describeVaultProblem(result.code)) return result
    onDeleted(
      result.ok
        ? `Deleted ${name}.`
        : `Deleted ${name}. The list of hosts could not be changed, but Thirl asks for the password there as well.`
    )
    return { ok: true, value: undefined }
  }

  return (
    <li className={`stack ${styles.row}`}>
      <div>
        <p className={styles.name}>{describePassword(password)}</p>
        <Users hosts={hosts} />
      </div>
      <div ref={buttons} className="cluster" role="group" aria-label={name}>
        {Object.entries(tasks).map(([one, label]) => (
          <button
            key={one}
            data-task={one}
            aria-expanded={task === one}
            aria-label={`${label} ${name}`}
            onClick={() => setTask(task === one ? undefined : (one as Task))}
          >
            {label}
          </button>
        ))}
      </div>
      {task === 'rename' && (
        <ChangeForm
          label="New name"
          start={name}
          onChange={(value) => window.api.vault.renamePassword(id, value)}
          onDone={(value) => finish(`Renamed ${name} to ${value.trim()}.`)}
          onCancel={() => finish()}
        />
      )}
      {task === 'replace' && (
        <ChangeForm
          label="New password"
          hint={replaceHint(hosts)}
          isSecret
          onChange={(value) => window.api.vault.replacePassword(id, value)}
          onDone={() => finish(`Replaced ${name}.`)}
          onCancel={() => finish()}
        />
      )}
      {task === 'delete' && (
        <DeleteForm name={name} hosts={hosts} onDelete={remove} onCancel={() => finish()} />
      )}
    </li>
  )
}

/** More of them than this only show when the user asks. */
const mostShown = 5

function Users({ hosts }: { hosts: SavedHost[] | undefined }): React.JSX.Element | null {
  if (!hosts) return null
  if (hosts.length === 0) return <p className={styles.hint}>No host uses it.</p>
  const names = hosts.map(titleOf).join(', ')
  if (hosts.length <= mostShown) return <p className={styles.hint}>Used by {names}</p>
  return (
    <details className={styles.hint}>
      <summary>Used by {countOf(hosts.length, 'host')}</summary>
      <p>{names}</p>
    </details>
  )
}

function replaceHint(hosts: SavedHost[] | undefined): string {
  const users = hosts && hosts.length > 1 ? ` It counts for all ${hosts.length} hosts.` : ''
  return `Thirl encrypts it, and never shows it again.${users}`
}

interface ChangeFormProps {
  label: string
  hint?: string
  start?: string
  isSecret?: boolean
  onChange: (value: string) => Promise<Result<unknown>>
  onDone: (value: string) => void
  onCancel: () => void
}

/** Asks for another name or another password. */
function ChangeForm(props: ChangeFormProps): React.JSX.Element {
  const { label, hint, start, isSecret = false, onChange, onDone, onCancel } = props
  // The value is in no state of the page, because it can be a password.
  const field = useRef<HTMLInputElement>(null)
  const { problem, isWorking, run } = useVaultChange('Thirl could not save the change. Try again.')
  const id = useId()

  useEffect(() => field.current?.select(), [])

  const save = async (): Promise<void> => {
    if (!field.current || isWorking) return
    const { value } = field.current
    if (isSecret) field.current.form?.reset()
    if (await run(() => onChange(value))) onDone(value)
    else field.current?.focus()
  }

  return (
    <form
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label className={styles.field}>
        {label}
        <input
          ref={field}
          type={isSecret ? 'password' : 'text'}
          autoComplete="off"
          required
          // A name needs more than spaces.
          pattern={isSecret ? undefined : '.*\\S.*'}
          maxLength={isSecret ? longestPassword : longestPasswordName}
          defaultValue={start}
          aria-invalid={!!problem}
          aria-describedby={`${id}-hint ${id}-problem`}
        />
      </label>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      {problem && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Save</PrimaryButton>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

interface DeleteFormProps {
  name: string
  hosts: SavedHost[] | undefined
  onDelete: () => Promise<Result<unknown>>
  onCancel: () => void
}

/** Asks first, because there is no way back. */
function DeleteForm({ name, hosts, onDelete, onCancel }: DeleteFormProps): React.JSX.Element {
  const form = useRef<HTMLFormElement>(null)
  const { problem, isWorking, run } = useVaultChange('Thirl could not delete it. Try again.')
  const id = useId()

  useEffect(() => form.current?.querySelector('button')?.focus(), [])

  return (
    <form
      ref={form}
      className={`stack ${styles.form}`}
      aria-labelledby={`${id}-users`}
      onSubmit={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <p id={`${id}-users`}>
        Delete {name}? {describeUsers(hosts)} You cannot undo this.
      </p>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Keep</PrimaryButton>
        <button
          type="button"
          disabled={isWorking}
          aria-describedby={`${id}-users`}
          onClick={() => void run(onDelete)}
        >
          Delete
        </button>
      </div>
    </form>
  )
}

function describeUsers(hosts: SavedHost[] | undefined): string {
  if (!hosts) return 'Hosts that use it then ask for the password each time.'
  if (hosts.length === 0) return 'No host uses it.'
  const [use, ask] = hosts.length === 1 ? ['uses', 'asks'] : ['use', 'ask']
  return `${countOf(hosts.length, 'host')} ${use} it, and then ${ask} for the password each time.`
}

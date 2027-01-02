import { useEffect, useId, useRef, useState } from 'react'
import type { HostList, SavedHost } from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'
import { longestPassword, longestPasswordName, type SavedPassword } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { countOf, titleOf } from '../hosts/words'
import styles from './SavedPasswords.module.css'
import { useVaultChange } from './useVaultChange'
import { describePassword } from './words'

const tasks = { rename: 'Rename', replace: 'Replace', delete: 'Delete' } as const
type Task = keyof typeof tasks

export interface SavedPasswordRowProps {
  password: SavedPassword
  /** The hosts that use it. Undefined while they are not known. */
  hosts: SavedHost[] | undefined
  onHosts: (change: Promise<Result<HostList>>) => Promise<Result<HostList>>
  /** It is not in the vault any more, and so this row goes. */
  onGone: (text: string) => void
  /** A change was refused. Another running copy of Thirl can have changed the vault. */
  onRefused: () => void
  say: (text: string) => void
}

/** The password is deleted, but its hosts still refer to it. */
const deletedAnyway: number[] = [errorCodes.hostsUnavailable, errorCodes.unknownHost]

/** One saved password: what it is called, which hosts use it, and what the user can do with it. */
export function SavedPasswordRow(props: SavedPasswordRowProps): React.JSX.Element {
  const { password, hosts, onHosts, onGone, onRefused, say } = props
  const { id, name } = password
  const [task, setTask] = useState<Task>()
  const { problem, isWorking, run, dismiss } = useVaultChange(
    'Thirl could not save the change. Try again.',
    {
      [errorCodes.hostChanged]: 'Other hosts use it now, so nothing was deleted. Look at it again.'
    }
  )
  const buttons = useRef<HTMLDivElement>(null)

  const start = (next: Task | undefined): void => {
    // The user would not hear what becomes of a change that is under way.
    if (isWorking) return
    dismiss()
    setTask(next)
  }

  /** The field that had the focus goes away. */
  const finish = (): void => {
    if (task) buttons.current?.querySelector<HTMLElement>(`[data-task=${task}]`)?.focus()
    setTask(undefined)
  }

  const cancel = (): void => {
    if (!isWorking) finish()
  }

  /** @returns Whether the form is of no more use. */
  const make = async (change: () => Promise<Result<unknown>>, done: string): Promise<boolean> => {
    const result = await run(change)
    if (result.ok) {
      finish()
      say(done)
    } else if (result.code === errorCodes.unknownPassword) {
      onGone(`${name} is no longer in the vault.`)
    } else {
      onRefused()
      return false
    }
    return true
  }

  const remove = async (): Promise<void> => {
    const result = await run(() => onHosts(window.api.vault.deletePassword(id, hosts?.length)))
    if (result.ok) onGone(`Deleted ${name}.`)
    else if (deletedAnyway.includes(result.code)) {
      onGone(
        `Deleted ${name}. The list of hosts could not be changed, but Thirl asks for the password there as well.`
      )
    } else onRefused()
  }

  return (
    <li className={`stack ${styles.row}`}>
      <div>
        <p className={styles.name}>{describePassword(password)}</p>
        <UsedBy hosts={hosts} />
      </div>
      <div ref={buttons} className="cluster" role="group" aria-label={name}>
        {Object.entries(tasks).map(([one, label]) => (
          <button
            key={one}
            data-task={one}
            aria-expanded={task === one}
            aria-label={`${label} ${name}`}
            onClick={() => start(task === one ? undefined : (one as Task))}
          >
            {label}
          </button>
        ))}
      </div>
      {task === 'rename' && (
        <ChangeForm
          key={task}
          label="New name"
          start={name}
          problem={problem}
          isWorking={isWorking}
          onSave={(value) =>
            make(
              () => window.api.vault.renamePassword(id, value),
              `Renamed ${name} to ${value.trim()}.`
            )
          }
          onCancel={cancel}
        />
      )}
      {task === 'replace' && (
        <ChangeForm
          key={task}
          label="New password"
          hint={replaceHint(hosts)}
          isSecret
          problem={problem}
          isWorking={isWorking}
          onSave={(value) =>
            make(() => window.api.vault.replacePassword(id, value), `Replaced ${name}.`)
          }
          onCancel={cancel}
        />
      )}
      {task === 'delete' && (
        <DeleteForm
          question={`Delete ${name}? ${describeHosts(hosts)} You cannot undo this.`}
          problem={problem}
          isWorking={isWorking}
          onDelete={remove}
          onCancel={cancel}
        />
      )}
    </li>
  )
}

/** More of them than this only show when the user asks. */
const mostShown = 5

function UsedBy({ hosts }: { hosts: SavedHost[] | undefined }): React.JSX.Element | null {
  // Those that no host uses are in a list of their own, which says so.
  if (!hosts?.length) return null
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
  problem: string | undefined
  isWorking: boolean
  /** Returns whether the form is of no more use. */
  onSave: (value: string) => Promise<boolean>
  onCancel: () => void
}

/** Asks for another name or another password. */
function ChangeForm(props: ChangeFormProps): React.JSX.Element {
  const { label, hint, start, isSecret = false, problem, isWorking, onSave, onCancel } = props
  // The value is in no state of the page, because it can be a password.
  const field = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => field.current?.select(), [])

  const save = async (): Promise<void> => {
    if (!field.current || isWorking) return
    const { value } = field.current
    if (isSecret) field.current.form?.reset()
    if (!(await onSave(value))) field.current?.focus()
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
      <p role="status">{isWorking && 'Saving…'}</p>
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
  question: string
  problem: string | undefined
  isWorking: boolean
  onDelete: () => Promise<void>
  onCancel: () => void
}

/** Asks first, because there is no way back. */
function DeleteForm(props: DeleteFormProps): React.JSX.Element {
  const { question, problem, isWorking, onDelete, onCancel } = props
  const form = useRef<HTMLFormElement>(null)
  const id = useId()

  useEffect(() => form.current?.querySelector('button')?.focus(), [])

  return (
    <form
      ref={form}
      className={`stack ${styles.form}`}
      aria-labelledby={id}
      onSubmit={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <p id={id}>{question}</p>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <p role="status">{isWorking && 'Deleting…'}</p>
      <div className="cluster">
        <PrimaryButton>Keep</PrimaryButton>
        <button
          type="button"
          aria-describedby={id}
          onClick={() => {
            if (!isWorking) void onDelete()
          }}
        >
          Delete
        </button>
      </div>
    </form>
  )
}

function describeHosts(hosts: SavedHost[] | undefined): string {
  if (!hosts) return 'Hosts that use it then ask for the password each time.'
  if (hosts.length === 0) return 'No host uses it.'
  const [use, ask] = hosts.length === 1 ? ['uses', 'asks'] : ['use', 'ask']
  return `${countOf(hosts.length, 'host')} ${use} it, and then ${ask} for the password each time.`
}

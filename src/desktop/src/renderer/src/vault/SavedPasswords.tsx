import { useEffect, useId, useRef, useState } from 'react'
import type { HostList, SavedHost } from '../../../shared/hosts'
import type { Result } from '../../../shared/result'
import type { SavedPassword, VaultState } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { ChangeMasterPassword } from './ChangeMasterPassword'
import { MasterPasswordFields } from './MasterPasswordFields'
import { SavedPasswordRow, type SavedPasswordRowProps } from './SavedPasswordRow'
import styles from './SavedPasswords.module.css'
import { openVault, useVault } from './useVault'
import { useVaultChange } from './useVaultChange'
import { describeVaultState } from './words'

export interface SavedPasswordsProps {
  /** Whether the engine is there. */
  ready: boolean
  /** The saved hosts. Undefined until they are known. */
  hosts: SavedHost[] | undefined
  /** Shows the hosts after a change. */
  onHosts: (change: Promise<Result<HostList>>) => Promise<Result<HostList>>
  /** Tells a screen reader something. */
  say: (text: string) => void
}

/** What is in the vault, by name, to keep tidy. No password ever shows. */
export function SavedPasswords(props: SavedPasswordsProps): React.JSX.Element {
  const { ready, hosts, onHosts, say } = props
  const vault = useVault(ready)
  // Without the engine, what it said last does not count.
  const state = ready ? vault.state : undefined
  const { passwords, refresh } = vault
  const title = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const wasClosed = useRef(false)
  const section = useRef<HTMLElement>(null)

  // The field that had the focus goes away with the unlock. A change of the master password keeps it.
  useEffect(() => {
    const hasFocus = section.current?.contains(document.activeElement)
    if (state === 'open' && wasClosed.current && !hasFocus) title.current?.focus()
    wasClosed.current = state === 'closed'
  }, [state])

  const sorted = state === 'open' ? passwords.toSorted(byName) : []
  const hostsOf = ({ id }: SavedPassword): SavedHost[] | undefined =>
    hosts?.filter(({ passwordId }) => passwordId === id)
  const unused = sorted.filter((password) => hostsOf(password)?.length === 0)
  const used = sorted.filter((password) => !unused.includes(password))
  const list = {
    hostsOf,
    onHosts,
    onGone: (text: string) => {
      refresh()
      say(text)
      title.current?.focus()
    },
    onRefused: refresh,
    say
  }

  return (
    <section ref={section} className={`stack ${styles.section}`} aria-labelledby={titleId}>
      <h3 ref={title} id={titleId} className={styles.title} tabIndex={-1}>
        Saved passwords
      </h3>
      {state === undefined && (
        <p role="status">{ready ? 'Looking for the vault…' : 'The engine is not running.'}</p>
      )}
      {state === 'closed' && <Unlock vault={state} />}
      {used.length > 0 && <PasswordList {...list} passwords={used} labelId={titleId} />}
      {unused.length > 0 && (
        <>
          <h4 id={`${titleId}-unused`} className={styles.title}>
            Not used by any host ({unused.length})
          </h4>
          <p className={styles.hint}>
            Delete the ones that you no longer need. If your list of hosts was lost, keep them until
            you have it back.
          </p>
          <PasswordList {...list} passwords={unused} labelId={`${titleId}-unused`} />
        </>
      )}
      {(state === 'none' || (state === 'open' && passwords.length === 0)) && (
        <p className={styles.hint}>
          There are none. You can save one with a host, or when you sign in to a saved host.
        </p>
      )}
      {(state === 'open' || state === 'closed') && <ChangeMasterPassword say={say} />}
      <VaultProblem state={state} />
    </section>
  )
}

interface PasswordListProps extends Omit<SavedPasswordRowProps, 'password' | 'hosts'> {
  passwords: SavedPassword[]
  hostsOf: (password: SavedPassword) => SavedHost[] | undefined
  labelId: string
}

function PasswordList(props: PasswordListProps): React.JSX.Element {
  const { passwords, hostsOf, labelId, ...row } = props
  return (
    <ul className={styles.list} aria-labelledby={labelId}>
      {passwords.map((password) => (
        <SavedPasswordRow
          key={password.id}
          {...row}
          password={password}
          hosts={hostsOf(password)}
        />
      ))}
    </ul>
  )
}

function byName(one: SavedPassword, other: SavedPassword): number {
  return one.name.localeCompare(other.name, undefined, { numeric: true })
}

function VaultProblem({ state }: { state: VaultState | undefined }): React.JSX.Element | null {
  const problem = describeVaultState(state)
  return problem ? <p className={styles.problem}>{problem}</p> : null
}

/** Asks for the master password only once the user wants to see the list. */
function Unlock({ vault }: { vault: VaultState }): React.JSX.Element {
  const [isAsking, setAsking] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const { problem, isWorking, run } = useVaultChange('Thirl could not open the vault. Try again.')

  useEffect(() => {
    if (isAsking) field.current?.focus()
  }, [isAsking])

  const unlock = async (): Promise<void> => {
    if (!field.current || isWorking) return
    // Read once and cleared, so that the page keeps no copy.
    const masterPassword = field.current.value
    field.current.form?.reset()
    const result = await run(() => openVault(vault, masterPassword))
    if (!result.ok) field.current?.focus()
  }

  if (!isAsking) {
    return (
      <div>
        <button onClick={() => setAsking(true)}>Unlock to see them</button>
      </div>
    )
  }
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        void unlock()
      }}
    >
      <MasterPasswordFields
        vault={vault}
        why="Thirl needs your master password to show what you saved."
        masterPassword={field}
        problem={problem}
        isWorking={isWorking}
      />
      <div>
        <PrimaryButton>Unlock</PrimaryButton>
      </div>
    </form>
  )
}

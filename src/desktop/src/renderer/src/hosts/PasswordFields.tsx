import { useEffect, useId, useRef, type RefObject } from 'react'
import {
  longestPassword,
  longestPasswordName,
  type SavedPassword,
  type VaultState
} from '../../../shared/vault'
import { SelectField } from '../controls/SelectField'
import { MasterPasswordFields } from '../vault/MasterPasswordFields'
import { describePassword } from '../vault/words'
import styles from './PasswordFields.module.css'
import type { SaveProblem } from './words'

/**
 * How a host is signed in to: the user is asked, or the password it has already, or another one that is saved, or one
 * to save now.
 */
export type PasswordChoice = 'ask' | 'saved' | 'existing' | 'new'

interface PasswordFieldsProps {
  choice: PasswordChoice
  onChoice: (choice: PasswordChoice) => void
  /** The host has a saved password already. */
  hasSaved: boolean
  vault: VaultState | undefined
  /** What the vault has, while it is open. */
  passwords: SavedPassword[]
  /** Which one of them the user chose. Empty for none. */
  chosenId: string
  onChosenId: (id: string) => void
  /** The new password. The form reads it once, so it is in no state of the page. */
  password: RefObject<HTMLInputElement | null>
  /** What to call it. */
  passwordName: RefObject<HTMLInputElement | null>
  /** The master password, only while the vault needs one. Likewise. */
  masterPassword: RefObject<HTMLInputElement | null>
  /** What was not taken in one of these fields. */
  problem?: SaveProblem
  /** The vault is being made or unlocked. */
  isWorking: boolean
}

/** Whether Thirl asks for the password of an SSH host, or saves it. */
export function PasswordFields(props: PasswordFieldsProps): React.JSX.Element {
  const { choice, onChoice, hasSaved, vault, passwords } = props
  const canChoose = vault === 'closed' || passwords.length > 0 || choice === 'existing'

  return (
    <>
      <SelectField
        label="Password"
        value={choice}
        onChange={(event) => onChoice(event.target.value as PasswordChoice)}
      >
        <option value="ask">Ask each time</option>
        {hasSaved && <option value="saved">Use the saved password</option>}
        {canChoose && <option value="existing">Choose a saved password</option>}
        <option value="new">{hasSaved ? 'Save another password' : 'Save a password'}</option>
      </SelectField>
      {choice === 'existing' && <ExistingPasswordFields {...props} />}
      {choice === 'new' && <NewPasswordFields {...props} />}
    </>
  )
}

/** Which of the saved passwords to use. Their names show once the vault is open. */
function ExistingPasswordFields(props: PasswordFieldsProps): React.JSX.Element {
  const { vault, passwords, chosenId, onChosenId, problem } = props
  const id = useId()
  const place = useRef<HTMLDivElement>(null)
  const wasClosed = useRef(false)
  const isWrong = problem?.field === 'savedPassword'

  // The field that had the focus goes away with the unlock.
  useEffect(() => {
    if (vault === 'open' && wasClosed.current) place.current?.querySelector('select')?.focus()
    wasClosed.current = vault === 'closed'
  }, [vault])

  if (vault !== 'open') return <VaultFields {...props} />
  const isThere = passwords.some((password) => password.id === chosenId)
  return (
    <div ref={place}>
      <SelectField
        label="Saved password"
        value={isThere ? chosenId : ''}
        required
        aria-invalid={isWrong}
        aria-describedby={`${id}-first${isWrong ? ` ${id}-problem` : ''}`}
        onChange={(event) => onChosenId(event.target.value)}
      >
        <option value="" disabled>
          {passwords.length > 0 ? 'Choose one' : 'There are none yet'}
        </option>
        {passwords.map((password) => (
          <option key={password.id} value={password.id}>
            {describePassword(password)}
          </option>
        ))}
      </SelectField>
      <p id={`${id}-first`} className={styles.hint}>
        Thirl asks you before it sends the password to this host for the first time.
      </p>
      {isWrong && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
    </div>
  )
}

/** A password to save, and what to call it. */
function NewPasswordFields(props: PasswordFieldsProps): React.JSX.Element {
  const { password, passwordName, problem } = props
  const id = useId()
  const isNameWrong = problem?.field === 'passwordName'

  return (
    <>
      <label className={styles.field}>
        New password
        <input
          ref={password}
          type="password"
          autoComplete="off"
          required
          maxLength={longestPassword}
          aria-describedby={`${id}-encrypted`}
        />
      </label>
      <p id={`${id}-encrypted`} className={styles.hint}>
        Thirl encrypts it, and never shows it again.
      </p>
      <label className={styles.field}>
        Name of the password (optional)
        <input
          ref={passwordName}
          autoComplete="off"
          maxLength={longestPasswordName}
          aria-invalid={isNameWrong}
          aria-describedby={`${id}-name${isNameWrong ? ` ${id}-problem` : ''}`}
        />
      </label>
      <p id={`${id}-name`} className={styles.hint}>
        To choose it for other hosts later. Without a name, Thirl calls it after the address.
      </p>
      {isNameWrong && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <VaultFields {...props} />
    </>
  )
}

function VaultFields(props: PasswordFieldsProps): React.JSX.Element {
  const { choice, vault, masterPassword, problem, isWorking } = props
  return (
    <MasterPasswordFields
      vault={vault}
      why={
        choice === 'existing'
          ? 'Thirl needs your master password to show what you saved.'
          : 'Thirl needs your master password to save another one.'
      }
      masterPassword={masterPassword}
      problem={problem?.field === 'masterPassword' ? problem.text : undefined}
      isWorking={isWorking}
    />
  )
}

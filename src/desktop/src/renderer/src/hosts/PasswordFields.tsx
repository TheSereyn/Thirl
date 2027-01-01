import { useId, type RefObject } from 'react'
import {
  longestMasterPassword,
  longestPassword,
  shortestMasterPassword,
  type VaultState
} from '../../../shared/vault'
import { SelectField } from '../controls/SelectField'
import { describeVaultState } from '../vault/words'
import styles from './PasswordFields.module.css'

/** How a host is signed in to: the user is asked, or the password it has already, or one to save now. */
export type PasswordChoice = 'ask' | 'saved' | 'new'

interface PasswordFieldsProps {
  choice: PasswordChoice
  onChoice: (choice: PasswordChoice) => void
  /** The host has a saved password already. */
  hasSaved: boolean
  vault: VaultState | undefined
  /** The new password. The form reads it once, so it is in no state of the page. */
  password: RefObject<HTMLInputElement | null>
  /** The master password, only while the vault needs one. Likewise. */
  masterPassword: RefObject<HTMLInputElement | null>
  /** Why the master password was not taken. */
  problem?: string
  /** The vault is being made or unlocked. */
  isWorking: boolean
}

/** Whether Thirl asks for the password of an SSH host, or saves it. */
export function PasswordFields(props: PasswordFieldsProps): React.JSX.Element {
  const { choice, onChoice, hasSaved, vault, password } = props
  const id = useId()

  return (
    <>
      <SelectField
        label="Password"
        value={choice}
        onChange={(event) => onChoice(event.target.value as PasswordChoice)}
      >
        <option value="ask">Ask each time</option>
        {hasSaved && <option value="saved">Use the saved password</option>}
        <option value="new">{hasSaved ? 'Save another password' : 'Save a password'}</option>
      </SelectField>
      {choice === 'new' && (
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
          <MasterPasswordFields {...props} vault={vault} />
        </>
      )}
    </>
  )
}

/** Makes or unlocks the vault, when it is not open. */
function MasterPasswordFields(props: PasswordFieldsProps): React.JSX.Element | null {
  const { vault, masterPassword, problem, isWorking } = props
  const id = useId()
  const unusable = describeVaultState(vault)
  if (vault !== 'none' && vault !== 'closed') {
    return (
      <p className={unusable && styles.problem} role={unusable ? 'alert' : 'status'}>
        {vault === undefined ? 'Looking for the vault…' : unusable}
      </p>
    )
  }
  const isNew = vault === 'none'
  const about = `${id}-about${problem ? ` ${id}-problem` : ''}`

  /** The browser then says so, and does not send the form. */
  const compare = (repeated: HTMLInputElement): void => {
    const isSame = repeated.value === masterPassword.current?.value
    repeated.setCustomValidity(isSame ? '' : 'The two master passwords are not the same.')
  }

  return (
    <fieldset className={`stack ${styles.vault}`}>
      <legend>{isNew ? 'Choose a master password' : 'Unlock your saved passwords'}</legend>
      <p id={`${id}-about`}>
        {isNew ? (
          <>
            It protects all your saved passwords, and Thirl asks for it once after each start.{' '}
            <strong>Nobody can recover it. If you forget it, your saved passwords are lost.</strong>
          </>
        ) : (
          'Thirl needs your master password to save another one.'
        )}
      </p>
      <label className={styles.field}>
        Master password
        <input
          ref={masterPassword}
          type="password"
          autoComplete="off"
          required
          minLength={isNew ? shortestMasterPassword : undefined}
          maxLength={longestMasterPassword}
          aria-invalid={!!problem}
          aria-describedby={about}
          onChange={(event) => {
            const repeated = event.target.form?.querySelector<HTMLInputElement>('[data-repeated]')
            if (repeated) compare(repeated)
          }}
        />
      </label>
      {isNew && (
        <label className={styles.field}>
          Master password again
          <input
            data-repeated
            type="password"
            autoComplete="off"
            required
            maxLength={longestMasterPassword}
            onChange={(event) => compare(event.target)}
          />
        </label>
      )}
      {isNew && <p className={styles.hint}>At least {shortestMasterPassword} characters.</p>}
      {problem && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <p role="status">
        {isWorking && (isNew ? 'Making the vault…' : 'Checking the master password…')}
      </p>
    </fieldset>
  )
}

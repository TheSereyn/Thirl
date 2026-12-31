import { useId, type RefObject } from 'react'
import { longestMasterPassword, type VaultState } from '../../../shared/vault'
import styles from './MasterPasswordFields.module.css'
import { NewMasterPasswordFields } from './NewMasterPasswordFields'
import { describeVaultState } from './words'

interface MasterPasswordFieldsProps {
  vault: VaultState | undefined
  /** Why Thirl asks for it, when there is a vault already. */
  why: string
  /** The form reads it once, so it is in no state of the page. */
  masterPassword: RefObject<HTMLInputElement | null>
  /** Why the last one was not taken. */
  problem: string | undefined
  /** The vault is being made or unlocked. */
  isWorking: boolean
}

/** Makes or unlocks the vault, when it is not open. */
export function MasterPasswordFields(props: MasterPasswordFieldsProps): React.JSX.Element {
  const { vault, why, masterPassword, problem, isWorking } = props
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
          why
        )}
      </p>
      {isNew ? (
        <NewMasterPasswordFields
          label="Master password"
          masterPassword={masterPassword}
          isWrong={!!problem}
          describedBy={about}
        />
      ) : (
        <label className={styles.field}>
          Master password
          <input
            ref={masterPassword}
            type="password"
            autoComplete="off"
            required
            maxLength={longestMasterPassword}
            aria-invalid={!!problem}
            aria-describedby={about}
          />
        </label>
      )}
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

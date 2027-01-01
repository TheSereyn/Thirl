import { useRef, type RefObject } from 'react'
import { longestMasterPassword, shortestMasterPassword } from '../../../shared/vault'
import styles from './MasterPasswordFields.module.css'

interface NewMasterPasswordFieldsProps {
  label: string
  /** The form reads it once, so it is in no state of the page. */
  masterPassword: RefObject<HTMLInputElement | null>
  isWrong?: boolean
  /** The ids of what a screen reader says about it. */
  describedBy?: string
}

/** Asks twice for a master password that the user makes up, because nobody can recover it. */
export function NewMasterPasswordFields(props: NewMasterPasswordFieldsProps): React.JSX.Element {
  const { label, masterPassword, isWrong = false, describedBy } = props
  const repeated = useRef<HTMLInputElement>(null)

  /** The browser then says so, and does not send the form. */
  const compare = (): void => {
    const isSame = repeated.current?.value === masterPassword.current?.value
    repeated.current?.setCustomValidity(isSame ? '' : 'The two master passwords are not the same.')
  }

  return (
    <>
      <label className={styles.field}>
        {label}
        <input
          ref={masterPassword}
          type="password"
          autoComplete="off"
          required
          minLength={shortestMasterPassword}
          maxLength={longestMasterPassword}
          aria-invalid={isWrong}
          aria-describedby={describedBy}
          onChange={compare}
        />
      </label>
      <label className={styles.field}>
        {label} again
        <input
          ref={repeated}
          type="password"
          autoComplete="off"
          required
          maxLength={longestMasterPassword}
          onChange={compare}
        />
      </label>
      <p className={styles.hint}>At least {shortestMasterPassword} characters.</p>
    </>
  )
}

import { useEffect, useId, useRef, useState } from 'react'
import { errorCodes } from '../../../shared/result'
import { longestMasterPassword } from '../../../shared/vault'
import { useHoldDialog } from '../controls/holdDialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import { NewMasterPasswordFields } from './NewMasterPasswordFields'
import styles from './SavedPasswords.module.css'
import { useVaultChange, type VaultChange } from './useVaultChange'

interface ChangeMasterPasswordProps {
  /** Tells a screen reader something. */
  say: (text: string) => void
}

/** Puts another master password in the place of the current one, which the user has to know. */
export function ChangeMasterPassword({ say }: ChangeMasterPasswordProps): React.JSX.Element {
  const [isAsking, setAsking] = useState(false)
  const [isDone, setDone] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const change = useVaultChange('Thirl could not change the master password. Try again.', {
    [errorCodes.engineUnavailable]: isUncertain
  })
  useHoldDialog(change.isWorking)

  /** The field that had the focus goes away. */
  const finish = (isChanged: boolean): void => {
    setAsking(false)
    setDone(isChanged)
    button.current?.focus()
  }

  const toggle = (): void => {
    // The user would not hear what becomes of a change that is under way.
    if (change.isWorking) return
    change.dismiss()
    if (isAsking) return finish(false)
    setAsking(true)
    setDone(false)
  }

  return (
    <>
      <div>
        <button ref={button} aria-expanded={isAsking} onClick={toggle}>
          Change the master password
        </button>
      </div>
      {isAsking && (
        <ChangeForm
          change={change}
          onDone={() => finish(true)}
          // The form goes away together with the engine.
          onUncertain={() => say(isUncertain)}
          onCancel={toggle}
        />
      )}
      <p role="status">
        {isDone &&
          'The master password is changed. Older copies of the vault file still open with the old one.'}
      </p>
    </>
  )
}

const isUncertain =
  'Thirl does not know whether the master password was changed. Try the new one first, and then the old one.'

interface ChangeFormProps {
  change: VaultChange
  onDone: () => void
  /** The engine did not say what became of it. */
  onUncertain: () => void
  onCancel: () => void
}

function ChangeForm(props: ChangeFormProps): React.JSX.Element {
  const { change, onDone, onUncertain, onCancel } = props
  const { problem, code, isWorking, run } = change
  // They are in no state of the page.
  const current = useRef<HTMLInputElement>(null)
  const wanted = useRef<HTMLInputElement>(null)
  const isTooShort = code === errorCodes.masterPasswordTooShort
  const id = useId()

  useEffect(() => current.current?.focus(), [])

  const save = async (): Promise<void> => {
    if (!current.current || !wanted.current || isWorking) return
    // Read once and cleared, so that the page keeps no copy.
    const typed = [current.current.value, wanted.current.value] as const
    current.current.form?.reset()
    const result = await run(() => window.api.vault.changeMasterPassword(...typed))
    if (result.ok) return onDone()
    if (result.code === errorCodes.engineUnavailable) onUncertain()
    const field = result.code === errorCodes.masterPasswordTooShort ? wanted : current
    field.current?.focus()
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
        Current master password
        <input
          ref={current}
          type="password"
          autoComplete="off"
          required
          maxLength={longestMasterPassword}
          aria-invalid={code === errorCodes.wrongMasterPassword}
          aria-describedby={`${id}-problem`}
        />
      </label>
      <NewMasterPasswordFields
        label="New master password"
        masterPassword={wanted}
        isWrong={isTooShort}
        describedBy={`${id}-about${isTooShort ? ` ${id}-problem` : ''}`}
      />
      <p id={`${id}-about`}>
        <strong>Nobody can recover it. If you forget it, your saved passwords are lost.</strong>{' '}
        Older copies of the vault file, such as those in a backup, still open with the old master
        password. If somebody else can know that, also change the passwords on your hosts.
      </p>
      {problem && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <p role="status">{isWorking && 'Changing the master password…'}</p>
      <div className="cluster">
        <PrimaryButton>Change</PrimaryButton>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

import { useRef, useState } from 'react'
import { errorCodes } from '../../../shared/result'
import { longestMasterPassword } from '../../../shared/vault'
import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'
import { describeVaultProblem } from './words'

interface UnlockPromptProps {
  address: string
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  /** The user rather types the password of the host. */
  onSkip: () => void
  onCancel: () => void
}

/** Asks for the master password, because a session needs a saved one. It goes away once the vault is open. */
export function UnlockPrompt(props: UnlockPromptProps): React.JSX.Element {
  const { address, afterDrop, onSkip, onCancel } = props
  const field = useRef<HTMLInputElement>(null)
  const [isChecking, setChecking] = useState(false)
  const [problem, setProblem] = useState<string>()

  const unlock = async (): Promise<void> => {
    if (!field.current || isChecking) return
    // Read once and cleared, so that the page keeps no copy.
    const masterPassword = field.current.value
    field.current.value = ''
    setChecking(true)
    setProblem(undefined)
    let code: number = errorCodes.engineUnavailable
    try {
      const result = await window.api.vault.unlock(masterPassword)
      if (result.ok) return
      code = result.code
    } catch (error) {
      console.error('The vault could not be unlocked:', error)
    } finally {
      setChecking(false)
    }
    setProblem(describeVaultProblem(code) ?? 'Thirl could not unlock the vault. Try again.')
    field.current?.focus()
  }

  return (
    <Prompt
      title="Unlock your saved passwords"
      field={field}
      // Whoever got it wrong was answering, and not typing for a shell.
      afterDrop={afterDrop && !problem}
      actions={
        <>
          <PrimaryButton>Unlock</PrimaryButton>
          <button type="button" onClick={onSkip}>
            Type the host’s password instead
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
      onSubmit={() => void unlock()}
      onCancel={onCancel}
    >
      {problem && <p role="alert">{problem}</p>}
      <p>
        The password for {address} is saved. Thirl asks for the master password once after each
        start.
      </p>
      <label className="stack">
        <span>Master password</span>
        <input
          ref={field}
          type="password"
          autoComplete="off"
          required
          maxLength={longestMasterPassword}
        />
      </label>
      <p role="status">{isChecking && 'Checking the master password…'}</p>
    </Prompt>
  )
}

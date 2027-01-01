import { useRef, useState } from 'react'
import type { SavedPasswordProblem } from '../../../shared/session'
import { CheckField } from '../controls/CheckField'
import { PrimaryButton } from '../controls/PrimaryButton'
import { describeSavedPassword } from '../vault/words'
import { Prompt } from './Prompt'

interface PasswordPromptProps {
  address: string
  /** The host refused the last password. */
  again: boolean
  /** Why the saved password did not do, if the host has one. */
  savedPassword?: SavedPasswordProblem
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  /** Offers to save the password. The value is what the box starts as. */
  save?: boolean
  onAnswer: (password: string, save: boolean) => void
  onCancel: () => void
}

export function PasswordPrompt(props: PasswordPromptProps): React.JSX.Element {
  const { address, again, savedPassword, afterDrop, save, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)
  const [isSaving, setSaving] = useState(save ?? false)

  const about = savedPassword && describeSavedPassword(savedPassword)
  const notice = about ?? (again ? 'The host did not accept that password. Try again.' : undefined)

  const submit = (): void => {
    if (!field.current) return
    // Read once and cleared, so that the page keeps no copy.
    const password = field.current.value
    field.current.value = ''
    onAnswer(password, isSaving)
  }

  return (
    <Prompt
      title="Sign in"
      field={field}
      // Whoever got it wrong was answering, and not typing for a shell.
      afterDrop={afterDrop && !again}
      actions={
        <>
          <PrimaryButton>Sign in</PrimaryButton>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
      onSubmit={submit}
      onCancel={onCancel}
    >
      {notice && <p role="alert">{notice}</p>}
      <label className="stack">
        <span>Password for {address}</span>
        <input ref={field} type="password" autoComplete="off" />
      </label>
      {save !== undefined && (
        <CheckField label="Save password" isOn={isSaving} onChange={setSaving} />
      )}
    </Prompt>
  )
}

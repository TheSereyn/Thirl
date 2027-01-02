import { useRef, useState } from 'react'
import type { KeyResult, RefusedPassword, SavedPasswordProblem } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { SaveBox, type SaveChoice, type SaveOffer } from '../vault/SaveBox'
import { describeSavedPassword } from '../vault/words'
import { Prompt } from './Prompt'
import { describeKey } from './words'

interface PasswordPromptProps {
  address: string
  /** The host refused the last password. */
  again: boolean
  /** Why the saved password did not do, if the host has one. */
  savedPassword?: SavedPasswordProblem
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  /** The saved password that the host refused. */
  refusedPassword?: RefusedPassword
  /** Why the key file did not do, if the host has one and the user does not know yet. */
  keyResult?: KeyResult
  /** Set to offer to save the password. */
  save?: SaveOffer
  onAnswer: (password: string, save: SaveChoice) => void
  onCancel: () => void
}

export function PasswordPrompt(props: PasswordPromptProps): React.JSX.Element {
  const { address, again, savedPassword, refusedPassword, keyResult, afterDrop } = props
  const { save, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)
  const [choice, setChoice] = useState<SaveChoice>(save?.start ?? 'none')

  const about = savedPassword && describeSavedPassword(savedPassword, refusedPassword?.name)
  const problem = again ? 'The host did not accept that password. Try again.' : undefined
  const notice = about ?? problem ?? (keyResult && describeKey(keyResult))

  const submit = (): void => {
    if (!field.current) return
    // Read once and cleared, so that the page keeps no copy.
    const password = field.current.value
    field.current.value = ''
    onAnswer(password, choice)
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
      {save && <SaveBox offer={save} choice={choice} onChoice={setChoice} />}
    </Prompt>
  )
}

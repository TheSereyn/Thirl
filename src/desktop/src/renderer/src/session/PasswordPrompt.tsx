import { PrimaryButton } from '../controls/PrimaryButton'
import { useContext, useRef } from 'react'
import { PaneExtras } from '../prototype/extras'
import { asksForPassword, isSaved } from '../prototype/vault'
import { Prompt } from './Prompt'

interface PasswordPromptProps {
  address: string
  /** The host refused the last password. */
  again: boolean
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  onAnswer: (password: string) => void
  onCancel: () => void
}

export function PasswordPrompt(props: PasswordPromptProps): React.JSX.Element {
  const { address, again, afterDrop, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)
  const save = useRef<HTMLInputElement>(null)
  const { vault, onUnlock, onSavePassword } = useContext(PaneExtras)
  const hasSaved = isSaved(address) && vault === 'closed'

  const submit = (): void => {
    if (!field.current) return
    // Read once and cleared, so that the page keeps no copy.
    const password = field.current.value
    field.current.value = ''
    onAnswer(password)
    if (save.current?.checked) onSavePassword?.(address)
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
      {again && <p role="alert">The host did not accept that password. Try again.</p>}
      {hasSaved && (
        <div className="cluster">
          <p>The vault has a password for this connection.</p>
          <button type="button" onClick={onUnlock}>
            Unlock vault
          </button>
        </div>
      )}
      <label className="stack">
        <span>Password for {address}</span>
        <input ref={field} type="password" autoComplete="off" />
      </label>
      {(asksForPassword(address) || (isSaved(address) && vault === 'none')) && (
        <label className="cluster">
          <input ref={save} type="checkbox" />
          Save password
        </label>
      )}
    </Prompt>
  )
}

import { PrimaryButton } from '../controls/PrimaryButton'
import { useRef } from 'react'
import { Prompt } from './Prompt'

interface PasswordPromptProps {
  address: string
  onAnswer: (password: string) => void
  onCancel: () => void
}

export function PasswordPrompt(props: PasswordPromptProps): React.JSX.Element {
  const { address, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)

  const submit = (): void => {
    if (!field.current) return
    // Read once and cleared, so that the page keeps no copy.
    const password = field.current.value
    field.current.value = ''
    onAnswer(password)
  }

  return (
    <Prompt
      title="Sign in"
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
      <label className="stack">
        <span>Password for {address}</span>
        <input ref={field} type="password" autoComplete="off" autoFocus />
      </label>
    </Prompt>
  )
}

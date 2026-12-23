import { useRef } from 'react'
import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from './Prompt'

interface UsernamePromptProps {
  /** The address, which names no user. */
  address: string
  onAnswer: (username: string) => void
  onCancel: () => void
}

/** Asks who signs in, when the address does not say so. */
export function UsernamePrompt(props: UsernamePromptProps): React.JSX.Element {
  const { address, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)

  return (
    <Prompt
      title="Who signs in?"
      actions={
        <>
          <PrimaryButton>Connect</PrimaryButton>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
      onSubmit={() => field.current && onAnswer(field.current.value.trim())}
      onCancel={onCancel}
    >
      <label className="stack">
        <span>Username on {address}</span>
        <input
          ref={field}
          required
          autoCapitalize="off"
          autoComplete="off"
          autoFocus
          spellCheck={false}
        />
      </label>
    </Prompt>
  )
}

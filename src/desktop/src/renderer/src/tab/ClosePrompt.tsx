import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'

interface ClosePromptProps {
  address: string
  onClose: () => void
  onKeep: () => void
}

/** Asks before closing a tab ends its session. It lies over the terminal, which the user can still read. */
export function ClosePrompt({ address, onClose, onKeep }: ClosePromptProps): React.JSX.Element {
  return (
    <Prompt
      title={`End the session with ${address}?`}
      urgent
      actions={
        <>
          <PrimaryButton>Keep open</PrimaryButton>
          <button type="button" onClick={onClose}>
            End the session and close
          </button>
        </>
      }
      onSubmit={onKeep}
      onCancel={onKeep}
    >
      <p>Programs that still run in it can stop.</p>
    </Prompt>
  )
}

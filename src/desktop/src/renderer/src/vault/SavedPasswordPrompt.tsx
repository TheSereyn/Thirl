import type { PasswordQuestion } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'

interface SavedPasswordPromptProps {
  address: string
  question: PasswordQuestion
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  onUse: () => void
  /** The user rather types the password of the host. */
  onSkip: () => void
}

/**
 * Asks whether a saved password may go to a host for the first time, or after a host refused it. For a new host, the main process asks
 * again in a window of the system.
 */
export function SavedPasswordPrompt(props: SavedPasswordPromptProps): React.JSX.Element {
  const { address, question, afterDrop, onUse, onSkip } = props
  const { name, isOtherHost, wasRefused } = question

  return (
    <Prompt
      title="Send the saved password to this host?"
      afterDrop={afterDrop}
      actions={
        <>
          <PrimaryButton>{isOtherHost ? 'Send it…' : 'Send it'}</PrimaryButton>
          <button type="button" onClick={onSkip}>
            Type the host’s password instead
          </button>
        </>
      }
      onSubmit={onUse}
      onCancel={onSkip}
    >
      {isOtherHost && (
        <p>
          Thirl has not sent the saved password “{name}” to {address} before. If you send it, that
          host learns the password. Thirl then uses it there from now on.
        </p>
      )}
      {wasRefused && (
        <p>
          A host did not accept the saved password “{name}”. It can have changed, and more wrong
          tries can lock the account. If you send it now, Thirl also uses it for its other hosts
          again.
        </p>
      )}
    </Prompt>
  )
}

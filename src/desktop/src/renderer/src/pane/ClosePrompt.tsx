import { PrimaryButton } from '../controls/PrimaryButton'
import { Prompt } from '../session/Prompt'

interface ClosePromptProps {
  address: string
  /** How many sessions closing ends. */
  count: number
  /** Whether it closes the whole tab, and not only this pane. */
  isTab: boolean
  onClose: () => void
  onKeep: () => void
}

/** Asks before closing ends a session. It lies over the terminal, which the user can still read. */
export function ClosePrompt(props: ClosePromptProps): React.JSX.Element {
  const { address, count, isTab, onClose, onKeep } = props
  const ended = count === 1 ? 'the session' : `${count} sessions`
  return (
    <Prompt
      title={
        count === 1 ? `End the session with ${address}?` : `End the ${count} sessions in this tab?`
      }
      urgent
      actions={
        <>
          <PrimaryButton>Keep open</PrimaryButton>
          <button type="button" onClick={onClose}>
            {`End ${ended} and close${isTab ? ' the tab' : ''}`}
          </button>
        </>
      }
      onSubmit={onKeep}
      onCancel={onKeep}
    >
      <p>Programs that still run in {count === 1 ? 'it' : 'them'} can stop.</p>
    </Prompt>
  )
}

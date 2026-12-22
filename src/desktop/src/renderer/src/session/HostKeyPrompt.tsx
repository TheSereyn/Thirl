import type { HostKey } from '../../../shared/session'
import styles from './HostKeyPrompt.module.css'
import { Prompt } from './Prompt'

interface HostKeyPromptProps {
  address: string
  hostKey: HostKey
  onAnswer: (accept: boolean) => void
}

export function HostKeyPrompt(props: HostKeyPromptProps): React.JSX.Element {
  const { address, hostKey, onAnswer } = props

  return (
    <Prompt
      title="Is this the right host?"
      actions={
        <button className="button" data-variant="primary">
          Connect
        </button>
      }
      onSubmit={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
    >
      <p>Compare this key with the one the host’s administrator gives you. Nothing is sent yet.</p>
      <dl className={styles.details}>
        <dt>Address</dt>
        <dd>{address}</dd>
        <dt>Key type</dt>
        <dd>{hostKey.type}</dd>
        <dt>Fingerprint</dt>
        <dd>{hostKey.fingerprint}</dd>
      </dl>
    </Prompt>
  )
}

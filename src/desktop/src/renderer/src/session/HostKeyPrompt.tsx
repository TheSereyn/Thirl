import type { HostKey, HostKeyAnswer } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { KeyDetails } from './KeyDetails'
import { Prompt } from './Prompt'
import { describeCheck } from './words'

interface HostKeyPromptProps {
  address: string
  hostKey: HostKey
  onAnswer: (answer: HostKeyAnswer) => void
}

/** Asks whether a host that Thirl does not know is the right one. */
export function HostKeyPrompt(props: HostKeyPromptProps): React.JSX.Element {
  const { address, hostKey, onAnswer } = props

  return (
    <Prompt
      title="Is this the right host?"
      actions={
        <>
          <PrimaryButton>Trust and connect</PrimaryButton>
          <button type="button" onClick={() => onAnswer('once')}>
            Connect once
          </button>
          <button type="button" onClick={() => onAnswer('cancel')}>
            Cancel
          </button>
        </>
      }
      onSubmit={() => onAnswer('trust')}
      onCancel={() => onAnswer('cancel')}
    >
      <p>
        You have not trusted this host before. Nothing is sent to sign in until you decide. The
        fingerprint must be the same as the one this command shows on the host:
      </p>
      <KeyDetails
        details={[
          ['Command', describeCheck(hostKey.type)],
          ['Address', address],
          ['Key type', hostKey.type],
          ['Fingerprint', hostKey.fingerprint]
        ]}
      />
    </Prompt>
  )
}

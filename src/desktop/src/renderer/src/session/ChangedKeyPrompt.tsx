import { useState } from 'react'
import type { HostKey, HostKeyAnswer } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { KeyDetails } from './KeyDetails'
import { Prompt } from './Prompt'
import { describeCheck } from './words'

interface ChangedKeyPromptProps {
  address: string
  hostKey: HostKey
  trustedKeys: HostKey[]
  onAnswer: (answer: HostKeyAnswer) => void
}

/** Warns that a trusted host offers another key. Enter and Escape both keep it blocked. */
export function ChangedKeyPrompt(props: ChangedKeyPromptProps): React.JSX.Element {
  const { address, hostKey, trustedKeys, onAnswer } = props
  const [replacing, setReplacing] = useState(false)
  const keepBlocked = (): void => onAnswer('cancel')

  if (replacing) {
    return (
      <Prompt
        key="replace"
        title="Replace the key you trusted?"
        urgent
        actions={
          <>
            <PrimaryButton>Keep blocked</PrimaryButton>
            <button
              type="button"
              // The second half of a double click on the step before must not confirm this one.
              onClick={(event) => event.detail < 2 && onAnswer('replace')}
            >
              Replace and connect
            </button>
          </>
        }
        onSubmit={keepBlocked}
        onCancel={keepBlocked}
      >
        <p>
          Do this only if you know why the key changed, and the fingerprint is the same as the one
          this command shows on the host. Thirl then forgets the old key.
        </p>
        <KeyDetails
          details={[
            ['Command', describeCheck(hostKey.type)],
            ['New key', `${hostKey.type} ${hostKey.fingerprint}`]
          ]}
        />
      </Prompt>
    )
  }

  return (
    <Prompt
      key="blocked"
      title={`Blocked: the key of ${address} has changed`}
      urgent
      actions={
        <>
          <PrimaryButton>Keep blocked</PrimaryButton>
          <button type="button" onClick={() => setReplacing(true)}>
            Replace the key…
          </button>
        </>
      }
      onSubmit={keepBlocked}
      onCancel={keepBlocked}
    >
      <p>
        Someone may be intercepting the connection, or the host was set up again. Nothing was sent,
        including your password.
      </p>
      <KeyDetails
        details={[
          ...trustedKeys.map((key): [string, string] => [
            'Trusted before',
            `${key.type} ${key.fingerprint}`
          ]),
          ['Offered now', `${hostKey.type} ${hostKey.fingerprint}`]
        ]}
      />
    </Prompt>
  )
}

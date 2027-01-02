import { useRef } from 'react'
import { PrimaryButton } from '../controls/PrimaryButton'
import styles from './PassphrasePrompt.module.css'
import { Prompt } from './Prompt'

interface PassphrasePromptProps {
  address: string
  /** Where the key is. */
  keyFile: string
  /** The last passphrase did not open it. */
  again: boolean
  /** The session had a shell, and dropped. See Prompt. */
  afterDrop: boolean
  onAnswer: (passphrase: string) => void
  onCancel: () => void
}

/** Asks for the passphrase of the key file that a session signs in with. */
export function PassphrasePrompt(props: PassphrasePromptProps): React.JSX.Element {
  const { address, keyFile, again, afterDrop, onAnswer, onCancel } = props
  const field = useRef<HTMLInputElement>(null)

  const submit = (): void => {
    if (!field.current) return
    // Read once and cleared, so that the page keeps no copy.
    const passphrase = field.current.value
    field.current.value = ''
    onAnswer(passphrase)
  }

  return (
    <Prompt
      title="Unlock your key"
      field={field}
      // Whoever got it wrong was answering, and not typing for a shell.
      afterDrop={afterDrop && !again}
      actions={
        <>
          <PrimaryButton>Unlock</PrimaryButton>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
      onSubmit={submit}
      onCancel={onCancel}
    >
      {again && (
        <p role="alert">
          That passphrase does not open the key. Try again. If you are sure that it is right, the
          file can be damaged.
        </p>
      )}
      <p>
        The key for {address} has a passphrase. It stays on this computer, and the host never gets
        it.
      </p>
      <p className={styles.path}>{keyFile}</p>
      <label className="stack">
        <span>Passphrase</span>
        <input ref={field} type="password" autoComplete="off" />
      </label>
    </Prompt>
  )
}

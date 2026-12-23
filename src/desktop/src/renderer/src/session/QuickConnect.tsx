import { PrimaryButton } from '../controls/PrimaryButton'
import { useLayoutEffect, useRef } from 'react'
import styles from './QuickConnect.module.css'

interface QuickConnectProps {
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The address to start with, so that it can be corrected or used again. */
  address: string
  problem?: string
  /** Takes the focus whenever it appears or has a new problem. */
  autoFocus: boolean
  onConnect: (address: string) => void
}

/** The field that opens a session from a typed address. */
export function QuickConnect(props: QuickConnectProps): React.JSX.Element {
  const { ready, address, problem, autoFocus, onConnect } = props
  const field = useRef<HTMLInputElement>(null)

  // On the first view, and whenever there is something to correct or connect again.
  // Before the page handles another key, as in Prompt.
  useLayoutEffect(() => {
    if (autoFocus) field.current?.select()
  }, [autoFocus, problem])

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault()
        if (field.current) onConnect(field.current.value)
      }}
    >
      <input
        ref={field}
        className={styles.address}
        aria-label="Address"
        defaultValue={address}
        aria-invalid={problem !== undefined}
        aria-describedby={problem ? 'address-problem' : undefined}
        placeholder="Connect to user@host"
        required
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
      />
      <PrimaryButton disabled={!ready}>Connect</PrimaryButton>
      {problem && (
        <p id="address-problem" className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}

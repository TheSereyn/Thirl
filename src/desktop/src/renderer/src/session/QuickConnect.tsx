import { useId, useRef, useState } from 'react'
import type { SessionKind, Destination } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { usePaneFocus } from '../pane/paneFocus'
import styles from './QuickConnect.module.css'
import { kindNames } from './words'

const placeholders: Record<SessionKind, string> = {
  ssh: 'Connect to user@host',
  telnet: 'Connect to host or host:port'
}

interface QuickConnectProps {
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** The kind and the address to start with, so that they can be corrected or used again. */
  kind: SessionKind
  address: string
  problem?: string
  /** Takes the focus whenever it appears or has a new problem. */
  autoFocus: boolean
  onConnect: (destination: Destination) => void
}

/** The field that opens a session from a typed address. */
export function QuickConnect(props: QuickConnectProps): React.JSX.Element {
  const { ready, address, problem, autoFocus, onConnect } = props
  const [kind, setKind] = useState(props.kind)
  const field = useRef<HTMLInputElement>(null)
  const problemId = useId()

  // On the first view, and whenever there is something to correct or connect again.
  usePaneFocus(field, problem, autoFocus)

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault()
        if (field.current) onConnect({ kind, address: field.current.value })
      }}
    >
      <select
        aria-label="Kind of session"
        value={kind}
        onChange={(event) => setKind(event.target.value as SessionKind)}
      >
        {Object.entries(kindNames).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <input
        ref={field}
        className={styles.address}
        aria-label="Address"
        defaultValue={address}
        aria-invalid={problem !== undefined}
        aria-describedby={problem ? problemId : undefined}
        placeholder={placeholders[kind]}
        required
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
      />
      <PrimaryButton disabled={!ready}>Connect</PrimaryButton>
      {problem && (
        <p id={problemId} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}

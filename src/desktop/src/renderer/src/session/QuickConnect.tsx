import { useCallback, useId, useRef } from 'react'
import type { Destination, SessionKind } from '../../../shared/session'
import { PrimaryButton } from '../controls/PrimaryButton'
import { usePaneFocus } from '../pane/paneFocus'
import { LineFields } from './LineFields'
import styles from './QuickConnect.module.css'
import { SerialPortField } from './SerialPortField'
import { useDestination } from './useDestination'
import { kindNames } from './words'

const placeholders: Record<Exclude<SessionKind, 'serial'>, string> = {
  ssh: 'Connect to user@host',
  telnet: 'Connect to host or host:port'
}

interface QuickConnectProps {
  /** Whether the engine is ready to connect. */
  ready: boolean
  /** What to start with, so that it can be corrected or used again. */
  destination: Destination
  problem?: string
  /** Takes the focus whenever it appears or has a new problem. */
  autoFocus: boolean
  onConnect: (destination: Destination) => void
}

/** The field that opens a session from a typed address. */
export function QuickConnect(props: QuickConnectProps): React.JSX.Element {
  const { ready, destination: last, problem, autoFocus, onConnect } = props
  const input = useDestination(last)
  const { kind, setKind, address, setAddress, port, setPort, line, setLine } = input
  const field = useRef<HTMLInputElement | HTMLSelectElement>(null)
  const setField = useCallback((element: HTMLInputElement | HTMLSelectElement | null) => {
    field.current = element
  }, [])
  const problemId = useId()

  // On the first view, and whenever there is something to correct or connect again.
  usePaneFocus(field, problem, autoFocus)

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault()
        onConnect(input.destination)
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
      {kind === 'serial' ? (
        <>
          <SerialPortField
            field={setField}
            ready={ready}
            port={port}
            problemId={problem ? problemId : undefined}
            onPort={setPort}
          />
        </>
      ) : (
        <input
          ref={setField}
          className={styles.address}
          aria-label="Address"
          value={address}
          aria-invalid={problem !== undefined}
          aria-describedby={problem ? problemId : undefined}
          placeholder={placeholders[kind]}
          required
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setAddress(event.target.value)}
        />
      )}
      <PrimaryButton disabled={!ready}>Connect</PrimaryButton>
      {kind === 'serial' && <LineFields line={line} onChange={setLine} />}
      {problem && (
        <p id={problemId} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}

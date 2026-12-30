import { useCallback, useEffect, useId, useRef, useState, type RefCallback } from 'react'
import { ChoiceField } from '../controls/ChoiceField'
import styles from './SerialPortField.module.css'

interface SerialPortFieldProps {
  /** Whether the engine can look for ports. */
  ready: boolean
  /** Only a screen reader gets the label. */
  hidesLabel?: boolean
  /** Undefined until the user chooses, or for the first session. */
  port: string | undefined
  /** The id of what is wrong with the port. */
  problemId?: string
  field?: RefCallback<HTMLInputElement | HTMLSelectElement>
  onPort: (port: string) => void
}

/** The serial ports of this computer to choose from. Any other can be typed. */
export function SerialPortField(props: SerialPortFieldProps): React.JSX.Element {
  const { ready, hidesLabel = true, port, problemId, field, onPort } = props
  const { ports, status, refresh } = usePorts(ready)
  const statusId = useId()
  // Until the list is there, the port of the last session is what we know of.
  const choices = ports ?? (port ? [port] : [])

  // The only port is most likely the one.
  const only = port === undefined && ports?.length === 1 ? ports[0] : undefined
  useEffect(() => {
    if (only !== undefined) onPort(only)
  }, [only, onPort])

  return (
    <>
      <ChoiceField
        ref={field}
        label="Port"
        hidesLabel={hidesLabel}
        choices={choices}
        value={port ?? ''}
        placeholder={ports ? 'Choose a port' : 'Looking for ports…'}
        mustType={ports?.length === 0}
        otherLabel="Name of the port"
        otherLength={1024}
        describedBy={problemId ?? statusId}
        isInvalid={problemId !== undefined}
        onChange={onPort}
      />
      <button type="button" aria-label="Refresh the ports" onClick={refresh}>
        Refresh
      </button>
      <p id={statusId} className={status ? styles.status : 'visually-hidden'} role="status">
        {status}
      </p>
    </>
  )
}

interface Ports {
  /** Undefined until Thirl has looked. */
  ports?: string[]
  /** What came of it, unless the list says it all. */
  status?: string
}

function usePorts(ready: boolean): Ports & { refresh: () => void } {
  const [found, setFound] = useState<Ports>({})
  /** Counts the searches, because an older one can end later. */
  const last = useRef(0)

  const find = useCallback(async (asked: boolean): Promise<void> => {
    const search = ++last.current
    const { ports, status } = await findPorts()
    // The list itself says it when the user did not ask.
    if (search === last.current) setFound({ ports, status: asked || !ports.length ? status : '' })
  }, [])

  useEffect(() => {
    if (ready) void find(false)
  }, [ready, find])

  const refresh = (): void => {
    setFound(({ ports }) => ({ ports, status: 'Looking for ports…' }))
    void find(true)
  }
  return { ...found, refresh }
}

async function findPorts(): Promise<Required<Ports>> {
  const answer = await window.api.serial.listPorts()
  return answer.ok
    ? { ports: answer.value, status: describePorts(answer.value.length) }
    : { ports: [], status: describePorts(undefined) }
}

/** @param count Undefined when Thirl could not look. */
function describePorts(count: number | undefined): string {
  switch (count) {
    case undefined:
      return 'Thirl could not look for serial ports. Refresh to try again, or type the name of one.'
    case 0:
      return 'No serial port found. Connect the adapter and refresh, or type a name such as COM3 or /dev/ttyUSB0.'
    case 1:
      return '1 port found.'
    default:
      return `${count} ports found.`
  }
}

import { useState } from 'react'
import {
  defaultLine,
  type Destination,
  type LineSettings,
  type SessionKind
} from '../../../shared/session'

interface DestinationInput {
  kind: SessionKind
  setKind: (kind: SessionKind) => void
  /** What the user typed for SSH and Telnet. */
  address: string
  setAddress: (address: string) => void
  /** The name of the serial port. Undefined until the user or the list of ports says which. */
  port: string | undefined
  setPort: (port: string) => void
  line: LineSettings
  setLine: (line: LineSettings) => void
  /** What all of it comes to. */
  destination: Destination
}

/**
 * What the user enters to say where to connect. Another kind keeps what was entered for the last.
 *
 * @param last What to start with.
 */
export function useDestination(last: Destination): DestinationInput {
  const isLastSerial = last.kind === 'serial'
  const [kind, setKind] = useState(last.kind)
  const [address, setAddress] = useState(isLastSerial ? '' : last.address)
  const [port, setPort] = useState(isLastSerial ? last.address : undefined)
  const [line, setLine] = useState(last.line ?? defaultLine)
  const destination = kind === 'serial' ? { kind, address: port ?? '', line } : { kind, address }
  return { kind, setKind, address, setAddress, port, setPort, line, setLine, destination }
}

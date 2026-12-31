import type { EngineStatus } from '../../../shared/engineStatus'
import { PrimaryButton } from '../controls/PrimaryButton'
import { EngineNotice } from '../engine/EngineNotice'
import { SessionNotice } from './SessionNotice'

interface EndedNoticeProps {
  reason: string
  engine: EngineStatus
  /** Not where the user does not work, because many sessions can end together. */
  urgent: boolean
  /** See SessionNotice. */
  takesFocus: boolean
  /** The address that its host has now, when that was changed since. */
  changedTo: string | undefined
  onReconnect: () => void
}

/** Says why the session ended, and offers a new one. */
export function EndedNotice(props: EndedNoticeProps): React.JSX.Element {
  const { reason, engine, urgent, takesFocus, changedTo, onReconnect } = props

  return (
    <SessionNotice
      label="Session ended"
      text={reason}
      urgent={urgent}
      takesFocus={takesFocus}
      onSubmit={onReconnect}
    >
      {changedTo && <p>The host was changed. Reconnect uses its new details, for {changedTo}.</p>}
      <PrimaryButton disabled={engine.state !== 'running'}>Reconnect</PrimaryButton>
      {engine.state === 'failed' && <EngineNotice status={engine} urgent={urgent} />}
    </SessionNotice>
  )
}

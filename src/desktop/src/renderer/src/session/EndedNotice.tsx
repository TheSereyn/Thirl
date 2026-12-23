import type { EngineStatus } from '../../../shared/engineStatus'
import { PrimaryButton } from '../controls/PrimaryButton'
import { EngineNotice } from '../engine/EngineNotice'
import { SessionNotice } from './SessionNotice'

interface EndedNoticeProps {
  reason: string
  engine: EngineStatus
  /** See SessionNotice. */
  takesFocus: boolean
  onReconnect: () => void
}

/** Says why the session ended, and offers a new one. */
export function EndedNotice(props: EndedNoticeProps): React.JSX.Element {
  const { reason, engine, takesFocus, onReconnect } = props

  return (
    <SessionNotice
      label="Session ended"
      text={reason}
      urgent
      takesFocus={takesFocus}
      onSubmit={onReconnect}
    >
      <PrimaryButton disabled={engine.state !== 'running'}>Reconnect</PrimaryButton>
      {engine.state === 'failed' && <EngineNotice status={engine} />}
    </SessionNotice>
  )
}

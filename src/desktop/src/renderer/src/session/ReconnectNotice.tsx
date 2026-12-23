import { useEffect, useState } from 'react'
import type { SessionStatus } from '../../../shared/session'
import { SessionNotice } from './SessionNotice'
import { describeDrop } from './words'

interface ReconnectNoticeProps {
  address: string
  /** Waiting for the next attempt, or connecting. */
  status: SessionStatus | undefined
  /** See SessionNotice. */
  takesFocus: boolean
  onReconnect: () => void
  onStop: () => void
}

/** Says that the session dropped, and when Thirl tries again. */
export function ReconnectNotice(props: ReconnectNoticeProps): React.JSX.Element {
  const { address, status, takesFocus, onReconnect, onStop } = props
  const waiting = status?.state === 'waitingToReconnect' ? status : undefined
  // The state while it connects does not say why it dropped.
  const [drop, setDrop] = useState(waiting?.reason)
  if (waiting && waiting.reason !== drop) setDrop(waiting.reason)
  const seconds = useSecondsUntil(waiting)

  const next =
    seconds > 0
      ? `Trying again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
      : 'Trying again…'

  return (
    <SessionNotice
      label="Reconnecting"
      text={`${describeDrop(address, drop ?? 'connectionLost')} ${next}`}
      takesFocus={takesFocus}
    >
      {/* Not disabled while it connects, because a button that is would lose the focus. */}
      <button type="button" aria-disabled={!waiting} onClick={() => waiting && onReconnect()}>
        Reconnect now
      </button>
      <button type="button" onClick={onStop}>
        Stop trying
      </button>
    </SessionNotice>
  )
}

/** Counts down the time that the session waits. 0 when it does not. */
function useSecondsUntil(waiting: { delayMilliseconds: number } | undefined): number {
  const [passed, setPassed] = useState({ waiting, seconds: 0 })
  if (passed.waiting !== waiting) setPassed({ waiting, seconds: 0 })

  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(
      () => setPassed(({ seconds }) => ({ waiting, seconds: seconds + 1 })),
      1000
    )
    return () => clearInterval(timer)
  }, [waiting])

  return waiting ? Math.max(0, Math.ceil(waiting.delayMilliseconds / 1000) - passed.seconds) : 0
}

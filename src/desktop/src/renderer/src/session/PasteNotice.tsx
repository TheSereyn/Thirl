import { useId, useLayoutEffect, useRef } from 'react'
import type { PasteProgress } from '../../../shared/session'
import styles from './PasteNotice.module.css'
import { PasteWaitField } from './PasteWaitField'
import { countLines } from './words'

interface PasteNoticeProps {
  progress: PasteProgress
  /** The wait after each line, in milliseconds. */
  wait: number
  onWait: (milliseconds: number) => void
  onStop: () => void
  /** The notice goes away while it has the focus. */
  onLeave: () => void
}

/** Shows how far a paste into a serial port is, and stops it. */
export function PasteNotice(props: PasteNoticeProps): React.JSX.Element {
  const { progress, wait, onWait, onStop, onLeave } = props
  const { sent, lines } = progress
  const textId = useId()
  const notice = useRef<HTMLDivElement>(null)
  const leave = useRef(onLeave)

  useLayoutEffect(() => {
    leave.current = onLeave
  })
  useLayoutEffect(() => {
    const element = notice.current
    return () => {
      if (element?.contains(document.activeElement)) leave.current()
    }
  }, [])

  return (
    <div ref={notice} className={`cluster ${styles.notice}`} role="group" aria-label="Paste">
      <span id={textId} className={styles.text}>
        Pasting: {sent} of {countLines(lines)} sent
      </span>
      <progress className={styles.progress} aria-labelledby={textId} value={sent} max={lines} />
      <button onClick={onStop}>Stop the paste</button>
      <PasteWaitForm wait={wait} onWait={onWait} />
    </div>
  )
}

/** Changes the wait once the user has typed it, because the paste goes on meanwhile. */
function PasteWaitForm({
  wait,
  onWait
}: Pick<PasteNoticeProps, 'wait' | 'onWait'>): React.JSX.Element {
  const typed = useRef(wait)

  function apply(): void {
    if (typed.current !== wait) onWait(typed.current)
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}
      onBlur={(event) => {
        if (event.currentTarget.checkValidity()) apply()
      }}
    >
      <PasteWaitField
        milliseconds={wait}
        onChange={(milliseconds) => (typed.current = milliseconds)}
      />
    </form>
  )
}

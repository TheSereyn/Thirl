import { useId, useLayoutEffect, useRef } from 'react'
import type { PasteProgress } from '../../../shared/session'
import styles from './PasteNotice.module.css'
import { PasteWaitField } from './PasteWaitField'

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
        Pasting: {sent} of {lines} lines sent
      </span>
      <progress className={styles.progress} aria-labelledby={textId} value={sent} max={lines} />
      <button onClick={onStop}>Stop the paste</button>
      <PasteWaitField milliseconds={wait} onChange={onWait} />
    </div>
  )
}

import { useState } from 'react'
import { isPasteWait, longestPasteWait } from '../../../shared/session'
import styles from './PasteWaitField.module.css'

interface PasteWaitFieldProps {
  milliseconds: number
  /** Gets only what is in range. */
  onChange: (milliseconds: number) => void
}

/** The wait after each line that the user pastes into a serial port. */
export function PasteWaitField({ milliseconds, onChange }: PasteWaitFieldProps): React.JSX.Element {
  /** What the user types can be out of range for a moment. */
  const [text, setText] = useState(String(milliseconds))

  return (
    <label className={styles.field}>
      Wait after each pasted line (ms)
      <input
        type="number"
        className={styles.number}
        value={text}
        min={0}
        max={longestPasteWait}
        required
        onChange={(event) => {
          setText(event.target.value)
          const value = event.target.valueAsNumber
          if (isPasteWait(value)) onChange(value)
        }}
      />
    </label>
  )
}

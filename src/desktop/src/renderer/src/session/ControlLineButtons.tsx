import { useState } from 'react'
import { controlLines, type ControlLine, type ControlLines } from '../../../shared/session'
import styles from './ControlLineButtons.module.css'
import { controlLineNames } from './words'

interface ControlLineButtonsProps {
  lines: ControlLines
  onSwitch: (line: ControlLine, isOn: boolean, onDone: (ok: boolean) => void) => void
}

/** Shows and switches the control lines of a serial port. */
export function ControlLineButtons(props: ControlLineButtonsProps): React.JSX.Element {
  const { lines, onSwitch } = props
  const [switching, setSwitching] = useState<ControlLine>()
  const [refused, setRefused] = useState<ControlLine>()

  const toggle = (line: ControlLine, isOn: boolean): void => {
    // Until the port answers, the button still shows how the line was.
    if (switching) return
    setSwitching(line)
    setRefused(undefined)
    onSwitch(line, isOn, (ok) => {
      setSwitching(undefined)
      if (!ok) setRefused(line)
    })
  }

  return (
    <>
      {controlLines.map((line) => {
        const isOn = lines[line]
        return (
          isOn !== undefined && (
            <button
              key={line}
              aria-pressed={isOn}
              aria-disabled={switching === line}
              onClick={() => toggle(line, !isOn)}
            >
              {controlLineNames[line]}
            </button>
          )
        )
      })}
      {refused && (
        <span className={styles.problem} role="alert">
          Could not switch {controlLineNames[refused]}.
        </span>
      )}
    </>
  )
}

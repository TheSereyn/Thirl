import { useState } from 'react'
import { flowControls, parities, type LineSettings } from '../../../shared/session'
import { ChoiceField } from '../controls/ChoiceField'
import { SelectField } from '../controls/SelectField'
import styles from './LineFields.module.css'
import { PasteWaitField } from './PasteWaitField'
import { describeLine, flowControlNames, parityNames } from './words'

const baudRates = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]

interface LineFieldsProps {
  line: LineSettings
  onChange: (line: LineSettings) => void
}

/** How the serial line is used. Closed at first, because most consoles need no change. */
export function LineFields({ line, onChange }: LineFieldsProps): React.JSX.Element {
  const [isOpen, setOpen] = useState(false)
  const set = (change: Partial<LineSettings>): void => onChange({ ...line, ...change })

  return (
    <details
      className={styles.line}
      open={isOpen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      // The browser cannot point to a field that is out of sight.
      onInvalidCapture={(event) => {
        event.currentTarget.open = true
      }}
    >
      <summary>Line settings: {describeLine(line)}</summary>
      <div className={styles.fields}>
        <ChoiceField
          label="Baud rate"
          choices={baudRates.map(String)}
          value={line.baudRate ? String(line.baudRate) : ''}
          mustType
          otherLabel="Other baud rate"
          otherLength={9}
          isNumber
          onChange={(value) => set({ baudRate: Number(value.replace(/\D/g, '')) })}
        />
        <Choice
          label="Data bits"
          names={{ 5: '5', 6: '6', 7: '7', 8: '8' }}
          value={line.dataBits}
          onChange={(value) => set({ dataBits: Number(value) })}
        />
        <Choice
          label="Parity"
          names={parityNames}
          value={line.parity}
          onChange={(value) => set({ parity: parities.find((parity) => parity === value) })}
        />
        <Choice
          label="Stop bits"
          names={{ 1: '1', 2: '2' }}
          value={line.stopBits}
          onChange={(value) => set({ stopBits: Number(value) })}
        />
        <Choice
          label="Flow control"
          names={flowControlNames}
          value={line.flowControl}
          onChange={(value) => set({ flowControl: flowControls.find((flow) => flow === value) })}
        />
        <Check label="DTR on" isOn={line.dtr} onChange={(dtr) => set({ dtr })} />
        {line.flowControl !== 'rtsCts' && (
          <Check label="RTS on" isOn={line.rts} onChange={(rts) => set({ rts })} />
        )}
        <PasteWaitField
          milliseconds={line.pasteWaitMilliseconds}
          onChange={(pasteWaitMilliseconds) => set({ pasteWaitMilliseconds })}
        />
      </div>
    </details>
  )
}

interface ChoiceProps {
  label: string
  /** What each value is called. */
  names: Record<string, string>
  value: string | number
  onChange: (value: string) => void
}

function Choice({ label, names, value, onChange }: ChoiceProps): React.JSX.Element {
  return (
    <SelectField label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {Object.entries(names).map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </SelectField>
  )
}

interface CheckProps {
  label: string
  isOn: boolean
  onChange: (isOn: boolean) => void
}

function Check({ label, isOn, onChange }: CheckProps): React.JSX.Element {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={isOn} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

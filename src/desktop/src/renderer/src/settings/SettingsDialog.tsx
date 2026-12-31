import { useId, useState, type CSSProperties } from 'react'
import {
  fontSizes,
  isFontSize,
  isLineHeight,
  lineHeights,
  terminalSchemes,
  type Settings,
  type TerminalSchemeName
} from '../../../shared/settings'
import { Dialog } from '../controls/Dialog'
import { schemeProperties, schemes } from '../terminal/schemes'
import { SavedPasswords, type SavedPasswordsProps } from '../vault/SavedPasswords'
import { FontField } from './FontField'
import styles from './SettingsDialog.module.css'

const schemeNames: Record<TerminalSchemeName, string> = {
  thirl: 'Thirl',
  gruvboxDark: 'Gruvbox Dark',
  dracula: 'Dracula',
  highContrast: 'High contrast'
}

interface SettingsDialogProps {
  settings: Settings
  /** Each change counts at once. */
  onChange: (changes: Partial<Settings>) => void
  /** For the list of saved passwords. */
  passwords: SavedPasswordsProps
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** The user sees behind it what a change does to the terminal. */
export function SettingsDialog(props: SettingsDialogProps): React.JSX.Element {
  const { settings, onChange, passwords, children, onClose } = props
  const {
    screenReaderMode,
    keepPasswords,
    terminalScheme,
    terminalFont,
    terminalFontSize,
    terminalLineHeight
  } = settings
  const id = useId()

  return (
    <Dialog title="Settings" startAt="input:checked" onClose={onClose}>
      {children}

      <fieldset className={styles.schemes}>
        <legend>Terminal colours</legend>
        {terminalSchemes.map((name) => (
          <label key={name} className={styles.scheme}>
            <input
              type="radio"
              name={`${id}-scheme`}
              checked={name === terminalScheme}
              onChange={() => onChange({ terminalScheme: name })}
            />
            {schemeNames[name]}
            <Swatches scheme={name} />
          </label>
        ))}
      </fieldset>

      <FontField
        font={terminalFont}
        scheme={schemes[terminalScheme]}
        fontSize={terminalFontSize}
        onUse={(font) => onChange({ terminalFont: font })}
      />

      <NumberField
        label="Font size"
        unit="pixels"
        limits={fontSizes}
        step={1}
        value={terminalFontSize}
        isValid={isFontSize}
        onChange={(size) => onChange({ terminalFontSize: size })}
      />

      <NumberField
        label="Line spacing"
        unit="times the height of the font"
        limits={lineHeights}
        step={0.1}
        value={terminalLineHeight}
        isValid={isLineHeight}
        onChange={(height) => onChange({ terminalLineHeight: height })}
      />

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={screenReaderMode}
          onChange={(event) => onChange({ screenReaderMode: event.target.checked })}
        />
        Screen reader mode
      </label>

      <div>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={keepPasswords}
            aria-describedby={`${id}-passwords`}
            onChange={(event) => onChange({ keepPasswords: event.target.checked })}
          />
          Keep passwords in memory to reconnect
        </label>
        <p id={`${id}-passwords`} className={styles.hint}>
          Each is encrypted, never saved, and gone when its session ends. When this is off, Thirl
          asks for the password after a drop.
        </p>
      </div>

      <SavedPasswords {...passwords} />
    </Dialog>
  )
}

interface NumberFieldProps {
  label: string
  unit: string
  limits: { smallest: number; largest: number }
  step: number
  value: number
  isValid: (value: number) => boolean
  onChange: (value: number) => void
}

function NumberField(props: NumberFieldProps): React.JSX.Element {
  const { label, unit, limits, step, value, isValid, onChange } = props
  /** What the user types, which can be no valid number yet. */
  const [typed, setTyped] = useState<string>()

  return (
    <label className="cluster">
      {label}
      <input
        type="number"
        min={limits.smallest}
        max={limits.largest}
        step={step}
        value={typed ?? value}
        onChange={(event) => {
          setTyped(event.target.value)
          const number = event.target.valueAsNumber
          if (isValid(number)) onChange(number)
        }}
        onBlur={() => setTyped(undefined)}
      />
      <span className={styles.hint}>
        {limits.smallest} to {limits.largest} {unit}
      </span>
    </label>
  )
}

function Swatches({ scheme }: { scheme: TerminalSchemeName }): React.JSX.Element {
  const { foreground, red, green, yellow, blue, magenta, cyan } = schemes[scheme]
  return (
    <span className={styles.swatches} style={schemeProperties(schemes[scheme])} aria-hidden>
      {[foreground, red, green, yellow, blue, magenta, cyan].map((colour) => (
        <span
          key={colour}
          className={styles.swatch}
          style={{ '--swatch': colour } as CSSProperties}
        />
      ))}
    </span>
  )
}

import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  fontSizes,
  isFontSize,
  terminalSchemes,
  type Settings,
  type TerminalSchemeName
} from '../../../shared/settings'
import { schemeProperties, schemes } from '../terminal/schemes'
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
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** Lies at the side, so that the user sees what a change does to the terminal. */
export function SettingsDialog(props: SettingsDialogProps): React.JSX.Element {
  const { settings, onChange, children, onClose } = props
  const { screenReaderMode, keepPasswords, terminalScheme, terminalFont, terminalFontSize } =
    settings
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  /** What the user types, which can be no size yet. */
  const [typedSize, setTypedSize] = useState<string>()

  useLayoutEffect(() => {
    if (!dialog.current || dialog.current.open) return
    dialog.current.showModal()
    // By itself, the browser goes to the first one.
    dialog.current.querySelector<HTMLElement>('input:checked')?.focus()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
    >
      <div className={`stack ${styles.body}`}>
        <header className={styles.header}>
          <h2 id={`${id}-title`} className={styles.title}>
            Settings
          </h2>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </header>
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

        <label className="cluster">
          Font size
          <input
            type="number"
            min={fontSizes.smallest}
            max={fontSizes.largest}
            value={typedSize ?? terminalFontSize}
            onChange={(event) => {
              setTypedSize(event.target.value)
              const size = event.target.valueAsNumber
              if (isFontSize(size)) onChange({ terminalFontSize: size })
            }}
            onBlur={() => setTypedSize(undefined)}
          />
          <span className={styles.hint}>
            {fontSizes.smallest} to {fontSizes.largest} pixels
          </span>
        </label>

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
      </div>
    </dialog>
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

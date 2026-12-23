import { useState } from 'react'
import { longestFontName } from '../../../shared/settings'
import { fontFamilyOf, isInstalled } from '../terminal/look'
import type { Scheme } from '../terminal/schemes'
import styles from './FontField.module.css'

interface FontFieldProps {
  /** The font that the terminals have. Empty for the one that comes with Thirl. */
  font: string
  scheme: Scheme
  /** In pixels. */
  fontSize: number
  onUse: (font: string) => void
}

/**
 * The user types the name of a font and sees it here first. The terminals get it only when they ask for that,
 * because a name can also be the start of another one.
 */
export function FontField({ font, scheme, fontSize, onUse }: FontFieldProps): React.JSX.Element {
  const [typed, setTyped] = useState(font)
  const name = typed.trim()

  return (
    <form
      className={styles.font}
      onSubmit={(event) => {
        event.preventDefault()
        onUse(name)
      }}
    >
      <label className={styles.name}>
        Font
        <input
          value={typed}
          maxLength={longestFontName}
          placeholder="Cascadia Mono"
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <button>Use this font</button>
      <p className={styles.status} role="status">
        {describe(name)}
      </p>
      <pre
        className={styles.preview}
        data-testid="preview"
        aria-hidden
        style={{
          backgroundColor: scheme.background,
          color: scheme.foreground,
          fontFamily: fontFamilyOf(name),
          fontSize
        }}
      >
        <span style={{ color: scheme.brightGreen }}>deploy@web-01</span>:~$ ls -l{'\n'}
        0O 1lI {'{}'} [] =&gt; != <span style={{ color: scheme.brightRed }}>error</span>
      </pre>
    </form>
  )
}

function describe(name: string): string {
  if (!name) return 'Cascadia Mono comes with Thirl.'
  if (isInstalled(name)) return `${name} is installed.`
  return `${name} is not installed, so Thirl uses Cascadia Mono.`
}

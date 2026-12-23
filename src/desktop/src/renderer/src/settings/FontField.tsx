import { useEffect, useState, type CSSProperties } from 'react'
import { longestFontName } from '../../../shared/settings'
import { fontFamilyOf, isInstalled } from '../terminal/look'
import { schemeProperties, type Scheme } from '../terminal/schemes'
import styles from './FontField.module.css'

const ownFont = 'Cascadia Mono'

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
  /** Undefined until the user types, because the settings can still arrive. */
  const [typed, setTyped] = useState<string>()
  const name = (typed ?? font).trim()
  const settled = useSettled(name)

  return (
    <form
      className={styles.font}
      onSubmit={(event) => {
        event.preventDefault()
        onUse(name)
        setTyped(undefined)
      }}
    >
      <label className={styles.name}>
        Font
        <input
          value={typed ?? font}
          maxLength={longestFontName}
          placeholder={ownFont}
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <button>Use this font</button>
      <p className={styles.status} role="status">
        {settled === font ? describeUsed(font) : describe(settled)}
      </p>
      <pre
        className={styles.preview}
        data-testid="preview"
        aria-hidden
        style={
          {
            ...schemeProperties(scheme),
            '--preview-font': fontFamilyOf(name),
            '--preview-size': `${fontSize}px`
          } as CSSProperties
        }
      >
        <span className={styles.green}>deploy@web-01</span>:~$ ls -l{'\n'}
        0O 1lI {'{}'} [] =&gt; != <span className={styles.red}>error</span>
      </pre>
    </form>
  )
}

/** The value once it stays the same for a moment, so that a screen reader does not read every letter. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 400)
    return () => clearTimeout(timer)
  }, [value])
  return settled
}

/** For the font that the terminals have. */
function describeUsed(font: string): string {
  if (!font) return `Thirl uses ${ownFont}.`
  if (isInstalled(font)) return `Thirl uses ${font}.`
  return `${font} is not installed, so Thirl uses ${ownFont}.`
}

/** For another one. */
function describe(name: string): string {
  if (!name) return `${ownFont} comes with Thirl.`
  return isInstalled(name) ? `${name} is installed.` : `${name} is not installed.`
}

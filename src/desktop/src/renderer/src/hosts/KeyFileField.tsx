import { useId, useState } from 'react'
import styles from './KeyFileField.module.css'

interface KeyFileFieldProps {
  /** Where the key is. Undefined until the user chose one. */
  path: string | undefined
  /** The user tried to save without one. */
  isMissing: boolean
  onPath: (path: string) => void
}

/** Which private key signs in to a host. The user chooses it in a window of the system, and cannot type a path. */
export function KeyFileField(props: KeyFileFieldProps): React.JSX.Element {
  const { path, isMissing, onPath } = props
  const id = useId()
  const [isChoosing, setIsChoosing] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const problem = hasFailed
    ? 'Thirl could not open the window to choose a file. Try again.'
    : isMissing && 'Choose a key file first.'

  const choose = async (): Promise<void> => {
    if (isChoosing) return
    setIsChoosing(true)
    setHasFailed(false)
    try {
      const chosen = await window.api.hosts.pickKeyFile()
      if (chosen !== undefined) onPath(chosen)
    } catch (error) {
      console.error('No key file could be chosen:', error)
      setHasFailed(true)
    } finally {
      setIsChoosing(false)
    }
  }

  return (
    <div className={styles.field}>
      <label htmlFor={`${id}-path`}>Key file</label>
      <div className={styles.row}>
        {/* Grows, so that the name at the end of a long path is in sight. */}
        <textarea
          id={`${id}-path`}
          readOnly
          rows={1}
          value={path ?? ''}
          placeholder="None chosen"
          aria-invalid={!!problem}
          aria-describedby={`${id}-hint${problem ? ` ${id}-problem` : ''}`}
        />
        <button type="button" aria-disabled={isChoosing} onClick={() => void choose()}>
          Choose file…
        </button>
      </div>
      {problem && (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <p id={`${id}-hint`} className={styles.hint}>
        An RSA, ECDSA or Ed25519 key from OpenSSH or PuTTY. Thirl saves only where the file is. If
        the key has a passphrase, Thirl asks for it when you connect.
      </p>
    </div>
  )
}

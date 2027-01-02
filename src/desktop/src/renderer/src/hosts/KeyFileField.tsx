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
  const [failure, setFailure] = useState<string>()
  const problem = failure ?? (isMissing && 'Choose a key file first.')

  const choose = async (): Promise<void> => {
    if (isChoosing) return
    setIsChoosing(true)
    setFailure(undefined)
    try {
      const chosen = await window.api.hosts.pickKeyFile()
      // The engine opens no such file on Windows. See ADR 0010.
      if (chosen?.startsWith('\\\\')) {
        setFailure('That file is on another computer. Copy it to this one, and choose it there.')
      } else if (chosen !== undefined) onPath(chosen)
    } catch (error) {
      console.error('No key file could be chosen:', error)
      setFailure('Thirl could not open the window to choose a file. Try again.')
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

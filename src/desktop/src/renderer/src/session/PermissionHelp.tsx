import { useId, useRef, useState } from 'react'
import type { PortGroup } from '../../../shared/session'
import styles from './PermissionHelp.module.css'

/** Tells a user of Linux how to get to use serial ports. Thirl never runs the commands itself. */
export function PermissionHelp({ group }: { group: PortGroup }): React.JSX.Element {
  const titleId = useId()

  return (
    <section className={`stack ${styles.help}`} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.title}>
        Get permission
      </h3>
      {group.hasUser ? (
        <p>
          You are in the group {group.name}, which may use this port, but only since you last logged
          in. Log out and back in, then try again.
        </p>
      ) : (
        <>
          <p>
            The group {group.name} may use this port. Run this in a terminal to join it, then log
            out and back in.
          </p>
          <Commands commands={commandsFor(group)} />
        </>
      )}
    </section>
  )
}

/** On Fedora’s atomic editions the group can be missing from /etc/group, the only file that usermod changes. */
function commandsFor({ name, isOnlyInSystemFile }: PortGroup): string {
  const join = `sudo usermod -aG ${name} $USER`
  return isOnlyInSystemFile
    ? `grep '^${name}:' /usr/lib/group | sudo tee -a /etc/group\n${join}`
    : join
}

function Commands({ commands }: { commands: string }): React.JSX.Element {
  const text = useRef<HTMLPreElement>(null)
  const [status, setStatus] = useState('')

  const copy = (): void => {
    if (!text.current) return
    // The page may not use the clipboard by itself, but the browser copies what is selected.
    getSelection()?.selectAllChildren(text.current)
    setStatus(
      document.execCommand('copy') ? 'Copied.' : 'Could not copy. Press Ctrl+C to copy the text.'
    )
  }

  return (
    <>
      <pre ref={text} className={styles.commands}>
        {commands}
      </pre>
      <div className="cluster">
        <button type="button" onClick={copy}>
          Copy
        </button>
        <p role="status">{status}</p>
      </div>
    </>
  )
}

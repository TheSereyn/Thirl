import { useId } from 'react'
import { useSave } from '../hosts/useSave'
import type { Change } from '../hosts/useHosts'
import { OlderAlgorithmsWarning } from './OlderAlgorithmsWarning'
import styles from './OlderAlgorithmsHelp.module.css'

interface OlderAlgorithmsHelpProps {
  /** What the list calls the saved host of the session. Without one, it counts for the session only. */
  host: string | undefined
  /** Allows them, and connects again. Returns the change to the saved host, when there is one. */
  onAllow: () => Change | undefined
}

/** Offers to allow older algorithms, when the host has nothing newer and allowing them helps. */
export function OlderAlgorithmsHelp(props: OlderAlgorithmsHelpProps): React.JSX.Element {
  const { host, onAllow } = props
  const { problem, isSaving, save } = useSave()
  const titleId = useId()

  const allow = (): void => {
    if (isSaving) return
    const change = onAllow()
    if (change) save(() => change)
  }

  return (
    <section className={`stack ${styles.help}`} aria-labelledby={titleId}>
      <h3 id={titleId} className={styles.title}>
        Allow older algorithms?
      </h3>
      <OlderAlgorithmsWarning />
      <p>
        {host === undefined
          ? 'This counts for this session only. Save the session as a host to keep it.'
          : `This turns on the setting for ${host}.`}
      </p>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <div>
        <button type="button" onClick={allow}>
          Allow and connect
        </button>
      </div>
    </section>
  )
}

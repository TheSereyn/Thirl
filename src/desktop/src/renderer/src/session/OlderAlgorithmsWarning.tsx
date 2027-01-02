import styles from './OlderAlgorithmsWarning.module.css'

/** What the user has to know before they allow them for a host. */
export function OlderAlgorithmsWarning(): React.JSX.Element {
  return (
    <p className={styles.warning}>
      Older algorithms are less safe. Somebody on the way to the host could read the session, with
      the password that you type, or pretend to be the host. Allow them only for a device that has
      nothing newer, on a network that you trust. Thirl still prefers newer ones where the host
      offers them.
    </p>
  )
}

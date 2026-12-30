import styles from './SearchButton.module.css'

/** Searches the output of a session, for the mouse. */
export function SearchButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button
      className={styles.button}
      aria-label="Search"
      aria-keyshortcuts="Control+Shift+F"
      title="Search (Ctrl+Shift+F)"
      onClick={onClick}
    >
      <span className={styles.lens} />
    </button>
  )
}

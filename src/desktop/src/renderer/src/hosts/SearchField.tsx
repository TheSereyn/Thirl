import styles from './HostPanel.module.css'

interface SearchFieldProps {
  ref: React.Ref<HTMLInputElement>
  text: string
  onText: (text: string) => void
  /** The user wants to go to the results. */
  onResults: () => void
  /** The user wants to open the first result. */
  onFirst: () => void
}

/** Where the user types what to look for in the list of hosts. */
export function SearchField(props: SearchFieldProps): React.JSX.Element {
  const { ref, text, onText, onResults, onFirst } = props
  return (
    <input
      ref={ref}
      type="search"
      className={styles.search}
      aria-label="Search saved hosts"
      placeholder="Search"
      autoComplete="off"
      spellCheck={false}
      value={text}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        // An input method uses these keys itself.
        if (text.trim() === '' || event.nativeEvent.isComposing) return
        const go = { ArrowDown: onResults, Enter: onFirst }[event.key]
        if (!go) return
        // The terminal has the focus right after this, and would get the key as well.
        event.preventDefault()
        if (!event.repeat) go()
      }}
    />
  )
}

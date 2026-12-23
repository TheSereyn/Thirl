import '@xterm/xterm/css/xterm.css'

import { useEffect, useRef, useState } from 'react'
import { usePaneFocus } from '../pane/paneFocus'
import { openScreen, type Screen } from './screen'
import { SearchBar } from './SearchBar'
import styles from './TerminalView.module.css'

interface TerminalViewProps {
  /** Its tab is the one that shows. */
  tabShown: boolean
  /** Hidden, it keeps its size and its output. */
  hidden: boolean
  /** A question lies over it. */
  covered: boolean
  /** It has a shell, so it gets the keys. */
  active: boolean
  /** Not 0 while the user searches it. Goes up when they ask for that again. */
  searching: number
  /** The user is done with the search. */
  onSearchEnd: () => void
  /** Lets a screen reader read what is printed. Drawing is slower then. */
  forScreenReader: boolean
  /** Gets the terminal once it is on the page, and null when it goes. */
  onScreen: (screen: Screen | null) => void
  /** The user wants the focus out of the terminal. */
  onLeave: () => void
}

export function TerminalView(props: TerminalViewProps): React.JSX.Element {
  const { tabShown, hidden, covered, active, searching, onSearchEnd } = props
  const { forScreenReader, onScreen, onLeave } = props
  const container = useRef<HTMLDivElement>(null)
  const screen = useRef<Screen>(null)
  const [searched, setSearched] = useState<Screen | null>(null)

  useEffect(() => {
    if (!container.current) return
    const opened = openScreen(container.current, onLeave)
    screen.current = opened
    setSearched(opened)
    onScreen(opened)
    return () => {
      onScreen(null)
      screen.current = null
      opened.dispose()
    }
  }, [onScreen, onLeave])

  useEffect(() => screen.current?.setForScreenReader(forScreenReader), [forScreenReader])

  useEffect(() => screen.current?.setShown(tabShown), [tabShown])

  usePaneFocus(screen, undefined, active && !covered && !searching)

  return (
    <div className={styles.frame} data-hidden={hidden} inert={hidden || covered}>
      <div ref={container} className={styles.terminal} data-testid="terminal" />
      {searching > 0 && searched && (
        <SearchBar
          screen={searched}
          asked={searching}
          onClose={() => {
            // Also that of a session that has ended, which gets no keys otherwise.
            searched.focus()
            onSearchEnd()
          }}
        />
      )}
    </div>
  )
}

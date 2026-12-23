import '@xterm/xterm/css/xterm.css'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { openScreen, type Screen } from './screen'
import styles from './TerminalView.module.css'

interface TerminalViewProps {
  /** Hidden, it keeps its size and its output. */
  hidden: boolean
  /** It has a shell, so it gets the keys. */
  active: boolean
  /** Lets a screen reader read what is printed. Drawing is slower then. */
  forScreenReader: boolean
  /** Gets the terminal once it is on the page, and null when it goes. */
  onScreen: (screen: Screen | null) => void
  /** The user wants the focus out of the terminal. */
  onLeave: () => void
}

export function TerminalView(props: TerminalViewProps): React.JSX.Element {
  const { hidden, active, forScreenReader, onScreen, onLeave } = props
  const container = useRef<HTMLDivElement>(null)
  const screen = useRef<Screen>(null)

  useEffect(() => {
    if (!container.current) return
    const opened = openScreen(container.current, onLeave)
    screen.current = opened
    onScreen(opened)
    return () => {
      onScreen(null)
      screen.current = null
      opened.dispose()
    }
  }, [onScreen, onLeave])

  useEffect(() => screen.current?.setForScreenReader(forScreenReader), [forScreenReader])

  // Before the page handles another key, so that nothing typed is lost.
  useLayoutEffect(() => {
    if (active) screen.current?.focus()
  }, [active])

  return (
    <div className={styles.frame} data-hidden={hidden} inert={hidden}>
      <div ref={container} className={styles.terminal} data-testid="terminal" />
    </div>
  )
}

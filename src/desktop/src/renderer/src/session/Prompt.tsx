import { useId, useLayoutEffect, useRef } from 'react'
import styles from './Prompt.module.css'

interface PromptProps {
  title: string
  children: React.ReactNode
  /** The buttons. The one that submits answers Enter, and `onCancel` answers Escape. */
  actions: React.ReactNode
  /** Interrupts a screen reader, for what must not be missed. */
  urgent?: boolean
  onCancel: () => void
  onSubmit: () => void
}

/**
 * A question that takes the place of the terminal. It takes the focus, so that a screen reader reads
 * it, unless a field in it does. Enter then answers nothing by accident.
 */
export function Prompt(props: PromptProps): React.JSX.Element {
  const { title, children, actions, urgent, onCancel, onSubmit } = props
  const id = useId()
  const dialog = useRef<HTMLFormElement>(null)

  // Before the page handles another key. A plain effect runs later, and a Tab in between is lost.
  useLayoutEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus()
  }, [])

  return (
    <form
      ref={dialog}
      className={`stack ${styles.prompt}`}
      role={urgent ? 'alertdialog' : 'dialog'}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      tabIndex={-1}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
        // An Enter held down since the last question must not answer this one.
        if (event.key === 'Enter' && event.repeat) event.preventDefault()
      }}
    >
      <h2 id={`${id}-title`} className={styles.title}>
        {title}
      </h2>
      <div id={`${id}-text`} className="stack">
        {children}
      </div>
      <div className="cluster">{actions}</div>
    </form>
  )
}

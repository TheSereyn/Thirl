import { useEffect, useId, useRef } from 'react'
import styles from './Prompt.module.css'

interface PromptProps {
  title: string
  children: React.ReactNode
  /** The buttons and fields. */
  actions: React.ReactNode
  onCancel: () => void
  onSubmit: () => void
}

/**
 * A question that takes the place of the terminal. It takes the focus, so that a screen reader reads
 * it, unless a field in it does. Enter then answers nothing by accident.
 */
export function Prompt(props: PromptProps): React.JSX.Element {
  const { title, children, actions, onCancel, onSubmit } = props
  const id = useId()
  const dialog = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus()
  }, [])

  return (
    <form
      ref={dialog}
      className={`stack ${styles.prompt}`}
      role="dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      tabIndex={-1}
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
    >
      <h2 id={`${id}-title`} className={styles.title}>
        {title}
      </h2>
      <div id={`${id}-text`} className="stack">
        {children}
      </div>
      <div className="cluster">
        {actions}
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

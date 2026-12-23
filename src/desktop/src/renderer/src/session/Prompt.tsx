import { useId, useRef, type RefObject } from 'react'
import { usePaneFocus } from '../pane/paneFocus'
import styles from './Prompt.module.css'

interface PromptProps {
  title: string
  children: React.ReactNode
  /** The buttons. The one that submits answers Enter, and `onCancel` answers Escape. */
  actions: React.ReactNode
  /** Interrupts a screen reader, for what must not be missed. */
  urgent?: boolean
  /** The field to start in. */
  field?: RefObject<HTMLInputElement | null>
  /**
   * The session dropped, and the user can still be typing for its shell. So none of those keys goes into the
   * field or cancels.
   */
  afterDrop?: boolean
  onCancel: () => void
  onSubmit: () => void
}

/**
 * A question that takes the place of the terminal. It takes the focus, so that a screen reader reads
 * it, unless it has a field to start in. Enter then answers nothing by accident.
 */
export function Prompt(props: PromptProps): React.JSX.Element {
  const { title, children, actions, urgent, field, afterDrop, onCancel, onSubmit } = props
  const id = useId()
  const dialog = useRef<HTMLFormElement>(null)

  usePaneFocus(afterDrop ? dialog : (field ?? dialog))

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
        const isStray = afterDrop && event.target === event.currentTarget
        if (event.key === 'Escape' && !isStray) onCancel()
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

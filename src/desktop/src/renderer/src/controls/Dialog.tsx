import { useCallback, useId, useLayoutEffect, useRef } from 'react'
import { CloseDialog } from './closeDialog'
import styles from './Dialog.module.css'
import { HoldDialog } from './holdDialog'

interface DialogProps {
  title: string
  /** Finds the field to start in. By itself, the browser goes to the first one. */
  startAt: string
  children: React.ReactNode
  onClose: () => void
}

/** Lies at the side, so that the terminals stay in sight. */
export function Dialog({ title, startAt, children, onClose }: DialogProps): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const isHeld = useRef(false)
  const hold = useCallback((next: boolean) => {
    isHeld.current = next
  }, [])
  const close = (): void => {
    if (!isHeld.current) dialog.current?.close()
  }

  useLayoutEffect(() => {
    if (!dialog.current || dialog.current.open) return
    dialog.current.showModal()
    dialog.current.querySelector<HTMLElement>(startAt)?.focus()
  }, [startAt])

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // By the Escape key.
        if (isHeld.current) event.preventDefault()
      }}
      onClose={onClose}
    >
      <div className={`stack ${styles.body}`}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button onClick={close}>Close</button>
        </header>
        <HoldDialog value={hold}>
          <CloseDialog value={close}>{children}</CloseDialog>
        </HoldDialog>
      </div>
    </dialog>
  )
}

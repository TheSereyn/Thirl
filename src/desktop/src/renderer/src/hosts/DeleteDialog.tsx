import { useContext } from 'react'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import styles from './HostDialog.module.css'
import type { Change } from './useHosts'
import { useSave } from './useSave'

interface DeleteDialogProps {
  /** What the list calls the thing to delete. */
  name: string
  onDelete: () => Change
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** Asks before something goes from the list, because there is no way back. */
export function DeleteDialog(props: DeleteDialogProps): React.JSX.Element {
  const { name, onDelete, children, onClose } = props
  return (
    <Dialog title={`Delete ${name}?`} startAt="form button" onClose={onClose}>
      {children}
      <DeleteForm onDelete={onDelete} />
    </Dialog>
  )
}

function DeleteForm({ onDelete }: Pick<DeleteDialogProps, 'onDelete'>): React.JSX.Element {
  const close = useContext(CloseDialog)
  const { problem, isSaving, save } = useSave()

  return (
    <form
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <p>You cannot undo this. Sessions that are open go on.</p>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Keep</PrimaryButton>
        <button type="button" disabled={isSaving} onClick={() => save(onDelete)}>
          Delete
        </button>
      </div>
    </form>
  )
}

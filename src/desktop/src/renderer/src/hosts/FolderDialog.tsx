import { useContext, useId, useState } from 'react'
import { longestFolderName } from '../../../shared/hosts'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import styles from './FolderDialog.module.css'
import type { Change } from './useHosts'
import { useSave } from './useSave'

interface FolderDialogProps {
  title: string
  /** The name to change. Empty for a new folder. */
  name: string
  /** The names of the folders around it. */
  around?: string
  onSave: (name: string) => Change
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** The form for the name of a folder. */
export function FolderDialog(props: FolderDialogProps): React.JSX.Element {
  const { title, children, onClose } = props
  return (
    <Dialog title={title} startAt="input" onClose={onClose}>
      {children}
      <FolderForm {...props} />
    </Dialog>
  )
}

function FolderForm({ name: last, around, onSave }: FolderDialogProps): React.JSX.Element {
  const close = useContext(CloseDialog)
  const [name, setName] = useState(last)
  const { problem, isSaving, save } = useSave()
  const problemId = useId()

  return (
    <form
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (!isSaving) save(() => onSave(name.trim()))
      }}
    >
      {around && <p className={styles.around}>In {around}</p>}
      <label className={styles.field}>
        Name
        <input
          value={name}
          maxLength={longestFolderName}
          required
          // Not only spaces.
          pattern=".*\S.*"
          title="A name for the folder"
          autoComplete="off"
          aria-invalid={problem?.field === 'folderName'}
          aria-describedby={problem ? problemId : undefined}
          onChange={(event) => setName(event.target.value.replace(/\p{Cc}/gu, ' '))}
        />
      </label>
      {problem && (
        <p id={problemId} className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Save</PrimaryButton>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}

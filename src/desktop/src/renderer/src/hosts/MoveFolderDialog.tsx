import { useContext, useId, useState } from 'react'
import type { Folder } from '../../../shared/hosts'
import { CloseDialog } from '../controls/closeDialog'
import { Dialog } from '../controls/Dialog'
import { PrimaryButton } from '../controls/PrimaryButton'
import styles from './MoveFolderDialog.module.css'
import { PlaceField } from './PlaceField'
import { existingFolderId, type FolderPlace } from './tree'
import type { Change } from './useHosts'
import { useSave } from './useSave'

interface MoveFolderDialogProps {
  folder: Folder
  /** Every folder, to choose from. The engine says why one of them cannot be the place. */
  folders: FolderPlace[]
  onMove: (parentId: string | undefined) => Change
  /** What the window has to say. It cannot do so behind the dialog. */
  children: React.ReactNode
  onClose: () => void
}

/** The form for the place of a folder. */
export function MoveFolderDialog(props: MoveFolderDialogProps): React.JSX.Element {
  const { folder, children, onClose } = props
  return (
    <Dialog title={`Move ${folder.name}`} startAt="select" onClose={onClose}>
      {children}
      <MoveFolderForm {...props} />
    </Dialog>
  )
}

function MoveFolderForm({ folder, folders, onMove }: MoveFolderDialogProps): React.JSX.Element {
  const close = useContext(CloseDialog)
  const [wanted, setWanted] = useState(folder.parentId)
  // Something else can have deleted it. Then the folder stays where it is until the user chooses again.
  const parentId = wanted && (existingFolderId(folders, wanted) ?? folder.parentId)
  const { problem, isSaving, save } = useSave()
  const problemId = useId()

  return (
    <form
      className={`stack ${styles.form}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (parentId === folder.parentId) close()
        else if (!isSaving) save(() => onMove(parentId))
      }}
    >
      <PlaceField
        label="Move to"
        top="Top level"
        folders={folders}
        folderId={parentId}
        onChange={setWanted}
        isWrong={problem?.field === 'place' || problem?.field === 'folderName'}
        problemId={problem ? problemId : undefined}
      />
      <p className={styles.hint}>Everything in the folder moves with it.</p>
      {problem && (
        <p id={problemId} className={styles.problem} role="alert">
          {problem.text}
        </p>
      )}
      <div className="cluster">
        <PrimaryButton>Move</PrimaryButton>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}

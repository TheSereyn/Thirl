import { SelectField } from '../controls/SelectField'
import type { FolderPlace } from './tree'

interface PlaceFieldProps {
  label: string
  /** What the place outside all folders is called. */
  top: string
  /** Every folder, to choose from. */
  folders: FolderPlace[]
  /** Undefined at the top. */
  folderId: string | undefined
  onChange: (folderId: string | undefined) => void
  /** The folder cannot be used. */
  isWrong?: boolean
  /** The id of the element that says why. */
  problemId?: string
}

/** Lets the user choose a folder, or the top of the list. */
export function PlaceField(props: PlaceFieldProps): React.JSX.Element {
  const { label, top, folders, folderId, onChange, isWrong, problemId } = props
  return (
    <SelectField
      label={label}
      value={folderId ?? ''}
      aria-invalid={isWrong}
      aria-describedby={problemId}
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      <option value="">{top}</option>
      {folders.map(({ folder, path }) => (
        <option key={folder.id} value={folder.id}>
          {path}
        </option>
      ))}
    </SelectField>
  )
}

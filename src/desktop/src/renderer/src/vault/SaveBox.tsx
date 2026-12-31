import { CheckField } from '../controls/CheckField'
import { SelectField } from '../controls/SelectField'

/** What becomes of a typed password: nothing, or saved for this host, or in the place of the refused one. */
export type SaveChoice = 'none' | 'host' | 'all'

export interface SaveOffer {
  /** What the box starts as. */
  start: SaveChoice
  /** The saved password that the host refused, if the typed one can take its place. */
  refused?: {
    name: string
    /** How many saved hosts use it. */
    hosts: number
  }
}

interface SaveBoxProps {
  offer: SaveOffer
  choice: SaveChoice
  onChoice: (choice: SaveChoice) => void
}

/** Offers to save the password that the user types, or to update the one that the host refused. */
export function SaveBox({ offer, choice, onChoice }: SaveBoxProps): React.JSX.Element {
  const { refused } = offer
  const isShared = !!refused && refused.hosts > 1
  const label = !refused
    ? 'Save password'
    : `Update the saved password “${refused.name}”${isShared ? `, which ${refused.hosts} hosts use` : ''}`

  return (
    <>
      <CheckField
        label={label}
        isOn={choice !== 'none'}
        onChange={(isOn) => onChoice(!isOn ? 'none' : refused ? 'all' : 'host')}
      />
      {isShared && choice !== 'none' && (
        <SelectField
          label="Update it for"
          value={choice}
          onChange={(event) => onChoice(event.target.value as SaveChoice)}
        >
          <option value="all">All {refused.hosts} hosts</option>
          <option value="host">This host only</option>
        </SelectField>
      )}
    </>
  )
}

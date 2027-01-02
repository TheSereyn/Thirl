import { useId } from 'react'
import { CheckField } from '../controls/CheckField'
import { OlderAlgorithmsWarning } from '../session/OlderAlgorithmsWarning'

interface OlderAlgorithmsFieldProps {
  isOn: boolean
  onChange: (isOn: boolean) => void
}

/** Lets an SSH host use older algorithms, and says what is less safe about that. */
export function OlderAlgorithmsField(props: OlderAlgorithmsFieldProps): React.JSX.Element {
  const { isOn, onChange } = props
  const warningId = useId()
  return (
    <div>
      <CheckField
        label="Allow older algorithms"
        isOn={isOn}
        describedBy={warningId}
        onChange={onChange}
      />
      {/* Always there, because a screen reader only announces a change in what it knows. */}
      <div id={warningId} role="status">
        {isOn && <OlderAlgorithmsWarning />}
      </div>
    </div>
  )
}

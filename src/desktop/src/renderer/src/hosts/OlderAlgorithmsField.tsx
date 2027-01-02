import { useId } from 'react'
import { CheckField } from '../controls/CheckField'
import styles from './HostDialog.module.css'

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

export function OlderAlgorithmsWarning(): React.JSX.Element {
  return (
    <p className={styles.warning}>
      Older algorithms are less safe. Somebody on the way to the host could read the session, with
      the password that you type, or pretend to be the host. Allow them only for a device that has
      nothing newer, on a network that you trust. Thirl still uses newer ones where the host offers
      them.
    </p>
  )
}

import styles from './CheckField.module.css'

interface CheckFieldProps {
  label: string
  isOn: boolean
  /** The id of the element that says more about it. */
  describedBy?: string
  onChange: (isOn: boolean) => void
}

export function CheckField(props: CheckFieldProps): React.JSX.Element {
  const { label, isOn, describedBy, onChange } = props
  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={isOn}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  )
}

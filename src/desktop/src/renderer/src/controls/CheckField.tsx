import styles from './CheckField.module.css'

interface CheckFieldProps {
  label: string
  isOn: boolean
  onChange: (isOn: boolean) => void
}

export function CheckField({ label, isOn, onChange }: CheckFieldProps): React.JSX.Element {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={isOn} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

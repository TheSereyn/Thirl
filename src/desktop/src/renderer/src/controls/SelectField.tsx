import styles from './SelectField.module.css'

interface SelectFieldProps extends React.ComponentProps<'select'> {
  label: string
  /** Only a screen reader gets the label. */
  hidesLabel?: boolean
}

/** A list to choose from, below its label. The children are the options. */
export function SelectField(props: SelectFieldProps): React.JSX.Element {
  const { label, hidesLabel, ...select } = props
  return (
    <label className={styles.field}>
      <span className={hidesLabel ? 'visually-hidden' : undefined}>{label}</span>
      <select className={styles.select} {...select} />
    </label>
  )
}

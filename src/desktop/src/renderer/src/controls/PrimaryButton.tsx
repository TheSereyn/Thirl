import styles from './PrimaryButton.module.css'

interface PrimaryButtonProps {
  disabled?: boolean
  children: React.ReactNode
}

/** The button that submits a form. */
export function PrimaryButton({ disabled, children }: PrimaryButtonProps): React.JSX.Element {
  return (
    <button className={styles.primary} disabled={disabled}>
      {children}
    </button>
  )
}

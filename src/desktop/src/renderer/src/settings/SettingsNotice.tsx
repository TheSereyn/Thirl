import styles from './SettingsNotice.module.css'
import type { SettingsProblem } from './useSettings'

const words: Record<SettingsProblem, string> = {
  unreadable: 'Thirl could not read its settings, so it uses the defaults.',
  unsaved: 'Thirl could not save your settings. They last until you close it.'
}

interface SettingsNoticeProps {
  problem: SettingsProblem
  onDismiss: () => void
}

export function SettingsNotice({ problem, onDismiss }: SettingsNoticeProps): React.JSX.Element {
  return (
    <div className={styles.notice} role="alert">
      <p>{words[problem]}</p>
      <button onClick={onDismiss}>Dismiss</button>
    </div>
  )
}

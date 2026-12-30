import styles from './ProgressMark.module.css'
import type { Progress } from './sessionView'

/** The state of a session as a small shape. The words for it stand beside it. */
export function ProgressMark({ progress }: { progress: Progress }): React.JSX.Element {
  return <span className={styles.mark} data-progress={progress} aria-hidden="true" />
}

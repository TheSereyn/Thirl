import styles from './App.module.css'
import { EngineNotice } from './engine/EngineNotice'
import { useEngineStatus } from './engine/useEngineStatus'

export function App(): React.JSX.Element {
  const status = useEngineStatus()

  return (
    <main className={styles.app}>
      <h1 className="visually-hidden">Thirl</h1>
      <EngineNotice status={status} />
    </main>
  )
}

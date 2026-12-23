import { useCallback, useReducer, useRef } from 'react'
import styles from './App.module.css'
import { useEngineStatus } from './engine/useEngineStatus'
import { SettingsNotice } from './settings/SettingsNotice'
import { useSettings } from './settings/useSettings'
import { Announcements } from './workspace/Announcements'
import { TabPanel } from './workspace/TabPanel'
import { TabStrip } from './workspace/TabStrip'
import { useShortcuts } from './workspace/useShortcuts'
import { changeWorkspace, emptyWorkspace } from './workspace/workspace'

export function App(): React.JSX.Element {
  const engine = useEngineStatus()
  const { settings, problem, change, dismiss } = useSettings(engine.state)
  const forScreenReader = settings.screenReaderMode
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const { tabs, current, turn, messages } = workspace
  const strip = useRef<HTMLElement>(null)
  useShortcuts(dispatch, (tabs.find(({ id }) => id === current)?.panes.length ?? 0) > 1)

  // To the tab of the pane, from where every other tab and button is near.
  const leaveTerminal = useCallback(
    () => strip.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(),
    []
  )

  return (
    <div className={styles.app}>
      <h1 className="visually-hidden">Thirl</h1>
      <header ref={strip} className={styles.strip}>
        <TabStrip tabs={tabs} current={current} dispatch={dispatch} />
        <button
          className={styles.newTab}
          title="Ctrl+Shift+T"
          onClick={() => dispatch({ type: 'open' })}
        >
          New tab
        </button>
        <button
          className={styles.mode}
          aria-pressed={forScreenReader}
          onClick={() => change({ screenReaderMode: !forScreenReader })}
        >
          Screen reader mode
        </button>
      </header>
      {problem && (
        <SettingsNotice
          problem={problem}
          onDismiss={() => {
            dismiss()
            // The button has gone, so the focus goes back to the pane.
            dispatch({ type: 'select', tab: current })
          }}
        />
      )}
      <main className={styles.tabs}>
        {tabs.map((tab) => (
          <TabPanel
            key={tab.id}
            tab={tab}
            turn={tab.id === current ? turn : 0}
            engine={engine}
            forScreenReader={forScreenReader}
            dispatch={dispatch}
            onLeave={leaveTerminal}
          />
        ))}
      </main>
      <Announcements messages={messages} dispatch={dispatch} />
    </div>
  )
}

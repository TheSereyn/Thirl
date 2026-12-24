import { useCallback, useMemo, useReducer, useRef, useState } from 'react'
import styles from './App.module.css'
import { useEngineStatus } from './engine/useEngineStatus'
import { SettingsDialog } from './settings/SettingsDialog'
import { SettingsNotice } from './settings/SettingsNotice'
import { useSettings } from './settings/useSettings'
import { TerminalLook } from './terminal/look'
import { Announcements } from './workspace/Announcements'
import { Attention } from './workspace/Attention'
import { TabPanel } from './workspace/TabPanel'
import { TabStrip } from './workspace/TabStrip'
import { useShortcuts } from './workspace/useShortcuts'
import { changeWorkspace, emptyWorkspace } from './workspace/workspace'

export function App(): React.JSX.Element {
  const engine = useEngineStatus()
  const { settings, problem, change, dismiss } = useSettings(engine.state)
  const forScreenReader = settings.screenReaderMode
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const { tabs, current, turn } = workspace
  const strip = useRef<HTMLElement>(null)
  const [isSetting, setIsSetting] = useState(false)
  const isSplit = (tabs.find(({ id }) => id === current)?.panes.length ?? 0) > 1
  useShortcuts(dispatch, isSplit)

  const {
    terminalScheme: scheme,
    terminalFont: font,
    terminalFontSize: fontSize,
    terminalLineHeight: lineHeight
  } = settings
  const look = useMemo(
    () => ({ scheme, font, fontSize, lineHeight }),
    [scheme, font, fontSize, lineHeight]
  )

  // To the tab of the pane, from where every other tab and button is near.
  const leaveTerminal = useCallback(
    () => strip.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(),
    []
  )

  const announcements = <Announcements workspace={workspace} dispatch={dispatch} />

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
        <div className={styles.attention}>
          <Attention workspace={workspace} dispatch={dispatch} />
        </div>
        <button
          className={styles.mode}
          aria-pressed={forScreenReader}
          onClick={() => change({ screenReaderMode: !forScreenReader })}
        >
          Screen reader mode
        </button>
        <button className={styles.settings} onClick={() => setIsSetting(true)}>
          Settings
        </button>
      </header>
      {!isSetting && problem && (
        <SettingsNotice
          problem={problem}
          onDismiss={() => {
            dismiss()
            // The button has gone, so the focus goes back to the pane.
            dispatch({ type: 'return' })
          }}
        />
      )}
      <main className={styles.tabs}>
        <TerminalLook value={look}>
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
        </TerminalLook>
      </main>
      {isSetting && (
        <SettingsDialog
          settings={settings}
          onChange={change}
          onClose={() => {
            setIsSetting(false)
            dispatch({ type: 'return' })
          }}
        >
          {problem && <SettingsNotice problem={problem} onDismiss={dismiss} />}
          {announcements}
        </SettingsDialog>
      )}
      {!isSetting && announcements}
    </div>
  )
}

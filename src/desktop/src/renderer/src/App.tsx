import { useCallback, useMemo, useReducer, useRef, useState } from 'react'
import styles from './App.module.css'
import { useEngineStatus } from './engine/useEngineStatus'
import { HostDialogs, type HostTask } from './hosts/HostDialogs'
import { HostPanel } from './hosts/HostPanel'
import { pathTo, treeOf } from './hosts/tree'
import { useHosts } from './hosts/useHosts'
import { SettingsDialog } from './settings/SettingsDialog'
import { SettingsNotice } from './settings/SettingsNotice'
import { useSettings } from './settings/useSettings'
import { TabPanel } from './tab/TabPanel'
import { TerminalLook } from './terminal/look'
import { Announcements } from './workspace/Announcements'
import { Attention } from './workspace/Attention'
import { TabStrip } from './workspace/TabStrip'
import { useShortcuts } from './workspace/useShortcuts'
import { changeWorkspace, emptyWorkspace, sessionsOf } from './workspace/workspace'

export function App(): React.JSX.Element {
  const engine = useEngineStatus()
  const { settings, problem, change, dismiss } = useSettings(engine.state)
  const hosts = useHosts(engine.state)
  const { list } = hosts
  const tree = useMemo(() => treeOf(list ?? { hosts: [], folders: [] }), [list])
  /** The folders that the user closed. They all start open. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const saved = useMemo(() => new Set(list?.hosts.map(({ id }) => id)), [list])
  const reveal = (folder: string): void => {
    const path = new Set(pathTo(tree, folder))
    setClosed((last) => last.difference(path))
  }
  const forScreenReader = settings.screenReaderMode
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const { tabs, current, turn } = workspace
  const strip = useRef<HTMLElement>(null)
  const [dialog, setDialog] = useState<'settings' | HostTask>()
  const isSetting = dialog === 'settings'
  /** It shows from the start, and takes the focus only when the user asks for it. */
  const [hostPanel, setHostPanel] = useState<'shown' | 'askedFor' | 'hidden'>('shown')

  const toggleHosts = (): void => {
    setHostPanel(hostPanel === 'hidden' ? 'askedFor' : 'hidden')
    if (hostPanel !== 'hidden') dispatch({ type: 'return' })
  }
  useShortcuts(dispatch, toggleHosts)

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

  // To its tab, from where every other tab and button is near.
  const leaveTerminal = useCallback(
    () => strip.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(),
    []
  )

  const announcements = <Announcements workspace={workspace} dispatch={dispatch} />

  return (
    <div className={styles.app}>
      <h1 className="visually-hidden">Thirl</h1>
      <header ref={strip} className={styles.strip}>
        <button
          className={styles.hosts}
          title="Ctrl+Shift+L"
          aria-pressed={hostPanel !== 'hidden'}
          onClick={toggleHosts}
        >
          Hosts
        </button>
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
        <button className={styles.settings} onClick={() => setDialog('settings')}>
          Settings
        </button>
      </header>
      {!isSetting && problem && (
        <SettingsNotice
          problem={problem}
          onDismiss={() => {
            dismiss()
            // The button has gone, so the focus goes back to the tab.
            dispatch({ type: 'return' })
          }}
        />
      )}
      <div className={styles.body}>
        {hostPanel !== 'hidden' && (
          <HostPanel
            state={hosts}
            tree={tree}
            closed={closed}
            onClosed={setClosed}
            ready={engine.state === 'running'}
            takesFocus={hostPanel === 'askedFor'}
            onTask={setDialog}
            sessions={sessionsOf(workspace)}
            current={current}
            dispatch={dispatch}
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
                canSave={!!list && !(tab.view.host && saved.has(tab.view.host.id))}
                onTask={setDialog}
                dispatch={dispatch}
                onLeave={leaveTerminal}
              />
            ))}
          </TerminalLook>
        </main>
      </div>
      {isSetting && (
        <SettingsDialog
          settings={settings}
          onChange={change}
          onClose={() => {
            setDialog(undefined)
            dispatch({ type: 'return' })
          }}
        >
          {problem && <SettingsNotice problem={problem} onDismiss={dismiss} />}
          {announcements}
        </SettingsDialog>
      )}
      {dialog && dialog !== 'settings' && (
        <HostDialogs
          task={dialog}
          state={hosts}
          tree={tree}
          onReveal={reveal}
          ready={engine.state === 'running'}
          say={(text) => dispatch({ type: 'say', text })}
          onClose={() => {
            setDialog(undefined)
            // The button has gone when the host was saved.
            if (dialog.type === 'save') dispatch({ type: 'return' })
          }}
        >
          {announcements}
        </HostDialogs>
      )}
      {!dialog && announcements}
    </div>
  )
}

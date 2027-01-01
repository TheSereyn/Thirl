import { useCallback, useMemo, useReducer, useRef, useState } from 'react'
import type { SavedHost } from '../../shared/hosts'
import styles from './App.module.css'
import { useEngineStatus } from './engine/useEngineStatus'
import { HostDialogs, type HostTask } from './hosts/HostDialogs'
import { HostPanel } from './hosts/HostPanel'
import { pathTo, treeOf } from './hosts/tree'
import { useHosts } from './hosts/useHosts'
import { titleOf } from './hosts/words'
import { RestartDialog } from './hosts/RestartDialog'
import { isOpen, usesEarlierDetails } from './session/sessionView'
import { SettingsDialog } from './settings/SettingsDialog'
import { SettingsNotice } from './settings/SettingsNotice'
import { useSettings } from './settings/useSettings'
import { TabPanel } from './tab/TabPanel'
import { TerminalLook } from './terminal/look'
import { Announcements } from './workspace/Announcements'
import { Attention } from './workspace/Attention'
import { TabStrip } from './workspace/TabStrip'
import { useShortcuts } from './workspace/useShortcuts'
import {
  changeWorkspace,
  earlierSessionsOf,
  emptyWorkspace,
  sessionsOf,
  type TabState
} from './workspace/workspace'

export function App(): React.JSX.Element {
  const engine = useEngineStatus()
  const { settings, problem, change, dismiss } = useSettings(engine.state)
  const hosts = useHosts(engine.state)
  const { list } = hosts
  const tree = useMemo(() => treeOf(list ?? { hosts: [], folders: [] }), [list])
  /** The folders that the user closed. They all start open. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const saved = useMemo(() => new Map(list?.hosts.map((host) => [host.id, host])), [list])
  /** How many hosts use each saved password. */
  const sharing = useMemo(
    () => countBy(list?.hosts.flatMap(({ passwordId }) => passwordId ?? []) ?? []),
    [list]
  )
  const reveal = (folder: string): void => {
    const path = new Set(pathTo(tree, folder))
    setClosed((last) => last.difference(path))
  }
  const forScreenReader = settings.screenReaderMode
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const { tabs, current, turn } = workspace
  const savedOf = ({ view }: TabState): SavedHost | undefined =>
    view.host && saved.get(view.host.id)
  const earlier = new Set(
    tabs
      .filter((tab) => isOpen(tab.view) && usesEarlierDetails(tab.view, savedOf(tab)))
      .map(({ id }) => id)
  )
  const strip = useRef<HTMLElement>(null)
  const [dialog, setDialog] = useState<'settings' | HostTask>()
  /** A host that the user changed, and how many of its sessions need a restart to use that. */
  const [edited, setEdited] = useState<{ host: SavedHost; sessions: number }>()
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
        <TabStrip tabs={tabs} earlier={earlier} current={current} dispatch={dispatch} />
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
            earlier={earlier}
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
                saved={savedOf(tab)}
                sharing={sharing.get(savedOf(tab)?.passwordId ?? '') ?? 0}
                canSave={!!list && !savedOf(tab)}
                onTask={setDialog}
                onHosts={hosts.take}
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
          passwords={{
            ready: engine.state === 'running',
            // A list that cannot be read looks empty, and would say that no host uses them.
            hosts: hosts.problem ? undefined : list?.hosts,
            onHosts: hosts.take,
            say: (text) => dispatch({ type: 'say', text })
          }}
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
          onEdited={(host) => {
            const sessions = earlierSessionsOf(workspace, host).length
            if (sessions > 0) setEdited({ host, sessions })
          }}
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
      {!dialog && edited && (
        <RestartDialog
          name={titleOf(edited.host)}
          sessions={edited.sessions}
          onRestart={() => dispatch({ type: 'restart', host: edited.host })}
          onClose={() => setEdited(undefined)}
        >
          {announcements}
        </RestartDialog>
      )}
      {!dialog && !edited && announcements}
    </div>
  )
}

function countBy(ids: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}

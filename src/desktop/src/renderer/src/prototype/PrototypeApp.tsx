// PROTOTYPE. Three versions of the launch screen, the lock screen and the creation of a vault, over the real
// window with the library. `?variant=A|B|C` and `?start=` choose one, and so does the bar at the bottom.
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState
} from 'react'
import app from '../App.module.css'
import type { SessionView } from '../session/sessionView'
import { defaultSettings, type Settings } from '../../../shared/settings'
import { SettingsDialog } from '../settings/SettingsDialog'
import { TerminalLook } from '../terminal/look'
import { letterOf } from '../terminal/keys'
import { Announcements } from '../workspace/Announcements'
import { Attention } from '../workspace/Attention'
import { TabPanel } from '../workspace/TabPanel'
import { TabStrip } from '../workspace/TabStrip'
import { useShortcuts } from '../workspace/useShortcuts'
import { changeWorkspace, emptyWorkspace } from '../workspace/workspace'
import { LibraryContext, type Dialog, type LibraryTools } from './context'
import { Dialogs } from './dialogs'
import { PaneExtras } from './extras'
import {
  changeLibrary,
  connectionFrom,
  destinationFor,
  libraries,
  resolve,
  titleOf,
  type LibrarySize
} from './model'
import { useSuggestions } from './parts'
import styles from './prototype.module.css'
import { setVaultOpen } from './pretendHost'
import { SidePanel } from './SidePanel'
import {
  starts,
  variants,
  type Screen,
  type Start,
  type Trouble,
  type Variant,
  type VaultState
} from './vault'
import vaultStyles from './vault.module.css'
import { VaultScreen } from './VaultScreens'
import { VaultSettings, type LockSettings } from './VaultSettings'

const engine = { state: 'running', version: '1.0' } as const

const chosen = new URLSearchParams(location.search)
const variantIds = Object.keys(variants) as Variant[]

function remember(name: string, value: string): void {
  const url = new URL(location.href)
  url.searchParams.set(name, value)
  try {
    history.replaceState(null, '', url)
  } catch {
    // Not everywhere. The choice then lasts until the page is loaded again.
  }
}

/** Starts Thirl again whenever the situation changes. */
export function PrototypeApp(): React.JSX.Element {
  const [variant, setVariant] = useState<Variant>(
    variantIds.find((id) => id === chosen.get('variant')) ?? 'A'
  )
  const [start, setStart] = useState<Start>(
    (Object.keys(starts) as Start[]).find((id) => id === chosen.get('start')) ?? 'vault'
  )
  const [round, setRound] = useState(0)
  const step = (by: number): void => {
    const next = variantIds[(variantIds.indexOf(variant) + by + variantIds.length) % 3]
    remember('variant', next)
    setVariant(next)
  }
  return (
    <Window
      key={`${start}-${round}`}
      variant={variant}
      start={start}
      controls={
        <>
          <strong>Prototype</strong>
          <button aria-label="Previous version" onClick={() => step(-1)}>
            ←
          </button>
          <span>
            {variant}: {variants[variant]}
          </span>
          <button aria-label="Next version" onClick={() => step(1)}>
            →
          </button>
          <select
            aria-label="Situation"
            value={start}
            onChange={(event) => {
              remember('start', event.target.value)
              setStart(event.target.value as Start)
            }}
          >
            {Object.entries(starts).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button onClick={() => setRound(round + 1)}>Start again</button>
        </>
      }
    />
  )
}

interface WindowProps {
  variant: Variant
  start: Start
  controls: React.ReactNode
}

function Window({ variant, start, controls }: WindowProps): React.JSX.Element {
  const [size, setSize] = useState<LibrarySize>(start === 'first' ? 'empty' : 'small')
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const [library, change] = useReducer(changeLibrary, undefined, libraries[size])
  const [dialog, setDialog] = useState<Dialog>()
  const [hasPanel, setHasPanel] = useState(true)
  const [heard, setHeard] = useState('')
  const { tabs, current, turn } = workspace
  const [vault, setVault] = useState<VaultState>(start === 'first' ? 'none' : 'closed')
  const [trouble, setTrouble] = useState<Trouble | undefined>(
    start === 'damaged' || start === 'newer' ? start : undefined
  )
  const [screen, setScreen] = useState<Screen | undefined>(
    start === 'off' ? undefined : { kind: 'launch' }
  )
  const [isMissing, setMissing] = useState(false)
  const [notice, setNotice] = useState('')
  const [isSetting, setIsSetting] = useState(false)
  const [settings, setSettings] = useState<Settings>(defaultSettings)
  const [lockSettings, setLockSettings] = useState<LockSettings>({
    showsLaunch: start !== 'off',
    lockAfter: '15 minutes',
    locksWithSystem: true
  })
  const isCovered = screen?.kind === 'launch' || screen?.kind === 'lock'
  const sessions = tabs
    .flatMap(({ panes }) => panes)
    .filter(({ view }) => view.status && view.status.state !== 'ended').length

  useEffect(() => setVaultOpen(vault === 'open' && !isCovered), [vault, isCovered])
  /** Back to where the user was. */
  const leave = (): void => {
    setScreen(undefined)
    dispatch({ type: 'return' })
  }
  const lock = (): void => {
    if (vault !== 'open') return
    setIsSetting(false)
    setDialog(undefined)
    setNotice('')
    setScreen({ kind: 'lock' })
  }
  const ask = (want: 'unlock' | 'create', why?: string): void => {
    setIsSetting(false)
    setScreen({ kind: 'ask', want, why })
  }
  const wanted = vault === 'none' ? 'create' : 'unlock'
  const asked = screen?.kind === 'ask' ? screen : undefined
  const strip = useRef<HTMLElement>(null)
  const newest = useRef(library)
  useLayoutEffect(() => {
    newest.current = library
  }, [library])
  const isSplit = (tabs.find(({ id }) => id === current)?.panes.length ?? 0) > 1
  useShortcuts(dispatch, isSplit)

  const running = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { connection, view } of tabs.flatMap(({ panes }) => panes)) {
      if (connection && view.status?.state === 'connected') {
        counts.set(connection, (counts.get(connection) ?? 0) + 1)
      }
    }
    return counts
  }, [tabs])

  const tools: LibraryTools = {
    library,
    change,
    running,
    dialog,
    show: (next) => {
      if (next?.kind !== 'edit') return setDialog(next)
      dispatch({ type: 'edit', draft: next.draft, pane: next.pane })
    },
    say: (text) => dispatch({ type: 'say', text }),
    open: (ids, where, pane) => {
      // The newest, because an editor opens what it has just saved.
      const found = resolve(newest.current, ids)
      // Without a place, the user has said yes already.
      if (where && found.length > 10) return setDialog({ kind: 'openMany', ids, pane })
      dispatch({
        type: 'openConnections',
        where: found.length > 1 ? 'tab' : (where ?? 'tab'),
        pane: pane || undefined,
        items: found.map((connection) => ({
          connection: connection.id,
          title: titleOf(connection),
          destination: destinationFor(connection)
        }))
      })
    },
    save: (connection, pane) => {
      change({ type: 'save', connection })
      dispatch({ type: 'link', pane, connection: connection.id, title: titleOf(connection) })
      dispatch({ type: 'say', text: `Saved ${titleOf(connection)}.` })
    }
  }

  const onSave = useCallback((pane: string, view: SessionView) => {
    dispatch({ type: 'edit', draft: connectionFrom(view), pane })
  }, [])
  const extras = useMemo(
    () => ({
      onSave,
      useSuggestions,
      vault: vault,
      onUnlock: () =>
        setScreen({
          kind: 'ask',
          want: 'unlock',
          why: 'Then Thirl signs in every session that waits for a saved password.'
        }),
      onSavePassword: (address: string) => {
        const done = (): void => setNotice(`Saved the password for ${address}.`)
        if (vault === 'open') return void setTimeout(done, 700)
        // Only after the host accepted the password.
        setTimeout(
          () =>
            setScreen({
              kind: 'ask',
              want: vault === 'none' ? 'create' : 'unlock',
              why: `You are connected to ${address}. ${vault === 'none' ? 'Saving its password needs a vault.' : 'Unlock the vault to save its password.'}`,
              then: done,
              orElse: () =>
                setNotice(`You are connected to ${address}, but its password was not saved.`)
            }),
          900
        )
      }
    }),
    [onSave, vault]
  )

  /** Ctrl+Shift+L shows the library and goes to it, and from there hides it. */
  const toLibrary = (): void => {
    const panel = document.querySelector<HTMLElement>('aside')
    if (hasPanel && panel?.contains(document.activeElement)) {
      setHasPanel(false)
      dispatch({ type: 'return' })
    } else {
      setHasPanel(true)
      setTimeout(() => {
        const search = document.getElementById('library-search')
        ;(search ?? document.querySelector<HTMLElement>('aside button'))?.focus()
      })
    }
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (isCovered) {
      // None of the window's shortcuts work behind a password screen.
      if (event.ctrlKey && (event.shiftKey || event.key === 'Tab')) event.stopImmediatePropagation()
      return
    }
    if (!event.ctrlKey || !event.shiftKey || letterOf(event) !== 'l') return
    event.preventDefault()
    event.stopPropagation()
    if (!document.querySelector('dialog:modal')) toLibrary()
  })
  useEffect(() => {
    const key = (event: KeyboardEvent): void => onKey(event)
    // Roughly what a screen reader says about whatever gets the focus.
    const hear = (): void => {
      const field = document.activeElement
      const pointed = field?.getAttribute('aria-activedescendant')
      const at = (pointed && document.getElementById(pointed)) || field
      if (!at || at === document.body) return
      const titled = at.getAttribute('aria-labelledby')
      if (titled) {
        const about = [titled, at.getAttribute('aria-describedby')]
          .map((each) => each && document.getElementById(each)?.textContent)
          .filter(Boolean)
        return setHeard(`${about.join('. ')} (${at.getAttribute('role') ?? 'group'})`)
      }
      const labels = at instanceof HTMLInputElement ? at.labels?.[0]?.textContent : undefined
      const name = at.getAttribute('aria-label') ?? labels ?? at.textContent ?? ''
      const isSelected = at.getAttribute('aria-selected') === 'true' && 'selected'
      const isOpen = { true: 'expanded', false: 'collapsed' }[
        at.getAttribute('aria-expanded') ?? ''
      ]
      const role = at.getAttribute('role') ?? { BUTTON: 'button', INPUT: 'edit' }[at.tagName]
      const isRow = role === 'treeitem' || role === 'option' || role === 'row'
      setHeard(
        [name.trim().slice(0, 120), isRow ? isOpen : role, isSelected].filter(Boolean).join(', ')
      )
    }
    const later = (): void => void setTimeout(hear, 30)
    addEventListener('keydown', key, { capture: true })
    addEventListener('focusin', later)
    addEventListener('keyup', later)
    return () => {
      removeEventListener('keydown', key, { capture: true })
      removeEventListener('focusin', later)
      removeEventListener('keyup', later)
    }
  }, [])

  const look = useMemo(
    () => ({
      scheme: defaultSettings.terminalScheme,
      font: defaultSettings.terminalFont,
      fontSize: defaultSettings.terminalFontSize,
      lineHeight: defaultSettings.terminalLineHeight
    }),
    []
  )
  const leaveTerminal = useCallback(
    () => strip.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus(),
    []
  )
  const said = screen ? undefined : workspace.messages.at(-1)?.text

  return (
    <LibraryContext value={tools}>
      <PaneExtras value={extras}>
        <div className={`${app.app} ${styles.window}`}>
          <h1 className="visually-hidden">Thirl</h1>
          <div className={vaultStyles.frame}>
            <div
              className={vaultStyles.app}
              inert={isCovered}
              // The library is not encrypted, so version C may show it at launch.
              data-hidden={isCovered && !(variant === 'C' && screen.kind === 'launch')}
            >
              <header ref={strip} className={app.strip}>
                <button
                  className={app.newTab}
                  aria-pressed={hasPanel}
                  title="Ctrl+Shift+L"
                  onClick={() => (hasPanel ? setHasPanel(false) : toLibrary())}
                >
                  Library
                </button>
                <TabStrip tabs={tabs} current={current} dispatch={dispatch} />
                <button
                  className={app.newTab}
                  title="Ctrl+Shift+T"
                  onClick={() => dispatch({ type: 'open' })}
                >
                  New tab
                </button>
                <div className={app.attention}>
                  <Attention workspace={workspace} dispatch={dispatch} />
                </div>
                <LockControl
                  variant={variant}
                  vault={vault}
                  onLock={lock}
                  onAsk={(why) => ask(wanted, why)}
                />
                <button className={app.settings} onClick={() => setIsSetting(true)}>
                  Settings
                </button>
              </header>
              {notice && (
                <div className={vaultStyles.notice} role="status">
                  <p>{notice}</p>
                  <button
                    onClick={() => {
                      setNotice('')
                      dispatch({ type: 'return' })
                    }}
                  >
                    Dismiss
                  </button>
                </div>
              )}
              <div className={styles.middle}>
                {hasPanel && (
                  <SidePanel
                    key={size}
                    onHide={() => {
                      setHasPanel(false)
                      dispatch({ type: 'return' })
                    }}
                  />
                )}
                <main className={app.tabs}>
                  <TerminalLook value={look}>
                    {tabs.map((tab) => (
                      <TabPanel
                        key={tab.id}
                        tab={tab}
                        turn={tab.id === current ? turn : 0}
                        engine={engine}
                        forScreenReader={false}
                        dispatch={dispatch}
                        onLeave={leaveTerminal}
                      />
                    ))}
                  </TerminalLook>
                </main>
              </div>
              <Dialogs />
              {isSetting && (
                <SettingsDialog
                  settings={settings}
                  onChange={(changes) => setSettings({ ...settings, ...changes })}
                  onClose={() => {
                    setIsSetting(false)
                    if (!screen) dispatch({ type: 'return' })
                  }}
                >
                  <VaultSettings
                    vault={vault}
                    settings={lockSettings}
                    onChange={(changes) => setLockSettings({ ...lockSettings, ...changes })}
                    onAsk={(want) => ask(want)}
                  />
                </SettingsDialog>
              )}
              <Announcements workspace={workspace} dispatch={dispatch} />
            </div>
            {screen && (
              <VaultScreen
                key={`${variant}-${screen.kind}`}
                variant={variant}
                screen={screen}
                vault={vault}
                trouble={trouble}
                sessions={sessions}
                onUnlock={() => {
                  setVault('open')
                  if (screen.kind === 'lock' && isMissing) {
                    setNotice(
                      'Thirl is unlocked, but its vault file is gone. Saved passwords are not available. Your sessions carry on.'
                    )
                    setVault('closed')
                  }
                  asked?.then?.()
                  leave()
                }}
                onCreate={(hasBackup) => {
                  setVault('open')
                  setTrouble(undefined)
                  asked?.then?.()
                  if (hasBackup)
                    setNotice(
                      'The vault is ready. The system’s dialog to save a backup opens here.'
                    )
                  leave()
                }}
                onSkip={() => {
                  if (screen.kind === 'lock') {
                    setVault('closed')
                    dispatch({ type: 'endSessions' })
                  }
                  leave()
                }}
                onCancel={() => {
                  asked?.orElse?.()
                  leave()
                }}
              />
            )}
          </div>
          <footer className={styles.switcher}>
            {controls}
            <button disabled={vault !== 'open' || isCovered} onClick={lock}>
              15 idle minutes pass
            </button>
            <label>
              <input
                type="checkbox"
                checked={isMissing}
                onChange={(event) => setMissing(event.target.checked)}
              />{' '}
              Vault file disappears while locked
            </label>
            <label>
              Library{' '}
              <select
                value={size}
                onChange={(event) => {
                  const next = event.target.value as LibrarySize
                  setSize(next)
                  change({ type: 'replace', library: libraries[next]() })
                }}
              >
                <option value="empty">empty, first start</option>
                <option value="small">15 connections</option>
                <option value="large">about 400 connections</option>
              </select>
            </label>
            <span className={styles.heard} aria-hidden>
              Screen reader: {said ?? heard}
            </span>
          </footer>
        </div>
      </PaneExtras>
    </LibraryContext>
  )
}

/** How the window shows that auto-lock is off, and what locking offers then. Another way in each version. */
function LockControl(props: {
  variant: Variant
  vault: VaultState
  onLock: () => void
  onAsk: (why?: string) => void
}): React.JSX.Element {
  const { variant, vault, onLock, onAsk } = props
  if (vault === 'open') {
    return (
      <button className={app.newTab} onClick={onLock}>
        Lock
      </button>
    )
  }
  const what = vault === 'none' ? 'Create vault' : 'Unlock vault'
  if (variant === 'A') {
    return (
      <>
        <span className={vaultStyles.off}>Auto-lock is off</span>
        <button
          className={app.newTab}
          onClick={() =>
            onAsk(
              vault === 'none'
                ? 'Thirl can lock once you have a vault. Its master password unlocks it again.'
                : 'Thirl can lock once the vault is unlocked.'
            )
          }
        >
          Lock…
        </button>
      </>
    )
  }
  return variant === 'B' ? (
    <button
      className={app.newTab}
      title="Thirl does not lock by itself until then"
      onClick={() => onAsk()}
    >
      {what}
    </button>
  ) : (
    <button className={app.newTab} onClick={() => onAsk()}>
      {vault === 'none' ? 'No vault' : 'Vault closed'}, auto-lock off
    </button>
  )
}

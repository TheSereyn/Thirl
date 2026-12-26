// PROTOTYPE. The library as agreed on 26 December 2026, in the real window. The three variants that it was
// chosen from are in the first commit of this branch.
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
import { defaultSettings } from './settings'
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
import { SidePanel } from './SidePanel'

const engine = { state: 'running', version: '1.0' } as const

export function PrototypeApp(): React.JSX.Element {
  const [size, setSize] = useState<LibrarySize>('small')
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const [library, change] = useReducer(changeLibrary, undefined, libraries.small)
  const [dialog, setDialog] = useState<Dialog>()
  const [hasPanel, setHasPanel] = useState(true)
  const [heard, setHeard] = useState('')
  const { tabs, current, turn } = workspace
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
  const extras = useMemo(() => ({ onSave, useSuggestions }), [onSave])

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
  const said = workspace.messages.at(-1)?.text

  return (
    <LibraryContext value={tools}>
      <PaneExtras value={extras}>
        <div className={`${app.app} ${styles.window}`}>
          <h1 className="visually-hidden">Thirl</h1>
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
            <button className={app.settings} disabled>
              Settings
            </button>
          </header>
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
          <Announcements workspace={workspace} dispatch={dispatch} />
          <footer className={styles.switcher}>
            <strong>Prototype</strong>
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

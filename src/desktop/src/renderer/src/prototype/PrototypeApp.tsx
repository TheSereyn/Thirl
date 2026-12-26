// PROTOTYPE. Three answers to "How should the library look and behave", in the real window.
// Switch with the bar at the bottom, with Alt+1, Alt+2 and Alt+3, or with #a, #b and #c in the address.
import {
  useCallback,
  useEffect,
  useEffectEvent,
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
import { changeWorkspace, currentPane, emptyWorkspace } from '../workspace/workspace'
import { LibraryContext, type Dialog, type LibraryTools } from './context'
import { Dialogs } from './dialogs'
import { noSuggestions, PaneExtras } from './extras'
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
import { SidePanel } from './VariantA'
import { LibraryPage } from './VariantB'
import { Finder } from './VariantC'

const variants = { a: 'Side panel', b: 'Library page', c: 'Finder' }
type Variant = keyof typeof variants
const engine = { state: 'running', version: '1.0' } as const

const variantInAddress = (): Variant => {
  const name = location.hash.slice(1)
  return name === 'b' || name === 'c' ? name : 'a'
}

export function PrototypeApp(): React.JSX.Element {
  const [variant, setVariant] = useState(variantInAddress)
  const [size, setSize] = useState<LibrarySize>('small')
  const [workspace, dispatch] = useReducer(changeWorkspace, emptyWorkspace)
  const [library, change] = useReducer(changeLibrary, undefined, libraries.small)
  const [dialog, setDialog] = useState<Dialog>()
  const [hasPanel, setHasPanel] = useState(true)
  const [isFinding, setFinding] = useState(false)
  const [heard, setHeard] = useState('')
  const { tabs, current, turn } = workspace
  const strip = useRef<HTMLElement>(null)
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
    show: setDialog,
    say: (text) => dispatch({ type: 'say', text }),
    open: (ids, where, pane) => {
      const found = resolve(library, ids)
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
    setDialog({ kind: 'edit', draft: connectionFrom(view), pane })
  }, [])
  const extras = useMemo(
    () => ({
      onSave,
      StartPage: variant === 'b' ? LibraryPage : undefined,
      useSuggestions: variant === 'b' ? noSuggestions : useSuggestions
    }),
    [variant, onSave]
  )

  const go = (next: Variant): void => {
    history.replaceState(null, '', `#${next}`)
    setVariant(next)
    setFinding(false)
    setDialog(undefined)
  }

  /** Ctrl+Shift+L always leads to the library, wherever the variant has it. */
  const toLibrary = (): void => {
    if (variant === 'a') {
      const panel = document.querySelector<HTMLElement>('aside')
      if (hasPanel && panel?.contains(document.activeElement)) {
        setHasPanel(false)
        dispatch({ type: 'return' })
      } else {
        setHasPanel(true)
        setTimeout(() => document.getElementById('library-search')?.focus())
      }
    }
    if (variant === 'b') {
      const free = tabs.find((tab) => !currentPane(tab).view.status && !currentPane(tab).start)
      dispatch(free ? { type: 'select', tab: free.id } : { type: 'open' })
    }
    if (variant === 'c') setFinding(true)
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const picked = (['a', 'b', 'c'] as const)[['Digit1', 'Digit2', 'Digit3'].indexOf(event.code)]
    if (event.altKey && picked) {
      event.preventDefault()
      return go(picked)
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
            {variant !== 'b' && (
              <button
                className={app.newTab}
                aria-pressed={variant === 'a' ? hasPanel : undefined}
                title="Ctrl+Shift+L"
                onClick={() => (variant === 'a' && hasPanel ? setHasPanel(false) : toLibrary())}
              >
                {variant === 'a' ? 'Library' : 'Find or connect'}
              </button>
            )}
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
            {variant === 'a' && hasPanel && (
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
          {variant === 'c' && isFinding && (
            <Finder
              onClose={() => setFinding(false)}
              onConnect={(kind, address) => {
                const connection = connectionFrom({ kind, address })
                dispatch({
                  type: 'openConnections',
                  where: 'tab',
                  items: [{ destination: destinationFor(connection) }]
                })
              }}
            />
          )}
          <Dialogs editor={variant === 'a' ? 'side' : variant === 'b' ? 'inline' : 'centre'} />
          <Announcements workspace={workspace} dispatch={dispatch} />
          <footer className={styles.switcher}>
            <strong>Prototype</strong>
            {Object.entries(variants).map(([key, name]) => (
              <button key={key} aria-pressed={variant === key} onClick={() => go(key as Variant)}>
                {key.toUpperCase()}: {name}
              </button>
            ))}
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

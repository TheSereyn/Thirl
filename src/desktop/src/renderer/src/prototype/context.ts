// PROTOTYPE. What the variants share: the library, what can be done with it, and a selectable list.
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { Direction } from '../workspace/layout'
import type { Connection, Folder, Library, LibraryChange } from './model'

export type Where = 'tab' | Direction

export type Dialog =
  | { kind: 'edit'; draft: Connection; pane?: string }
  | { kind: 'folder'; folder: Folder }
  | { kind: 'move' | 'tag' | 'delete'; ids: string[] }
  | { kind: 'openMany'; ids: string[]; pane?: string }
  | { kind: 'menu'; ids: string[]; pane?: string; x: number; y: number }

export interface LibraryTools {
  library: Library
  change: (action: LibraryChange) => void
  /** How many connected sessions each connection has. */
  running: Map<string, number>
  dialog?: Dialog
  show: (dialog?: Dialog) => void
  /** Opens them, and asks first when there are many. */
  open: (ids: string[], where?: Where, pane?: string) => void
  save: (connection: Connection, pane?: string) => void
  say: (text: string) => void
}

export const LibraryContext = createContext<LibraryTools | undefined>(undefined)
export const useLibrary = (): LibraryTools => useContext(LibraryContext)!

export interface Selection {
  active?: string
  selected: string[]
  /** What an action is about. */
  targets: string[]
  setActive: (id: string, focus?: boolean) => void
  clear: () => void
  rowProps: (id: string) => React.HTMLAttributes<HTMLElement>
}

/** A list in which the arrows move and select, as in a file manager. `rows` are the ids that show. */
export function useSelection(
  rows: string[],
  nameOf: (id: string) => string,
  options: {
    pane?: string
    prefix: string
    onKey?: (event: React.KeyboardEvent, id: string) => boolean
  }
): Selection {
  const { show, open } = useLibrary()
  const [state, setState] = useState<{ active?: string; anchor?: string; selected: string[] }>({
    selected: []
  })
  const typed = useRef({ text: '', at: 0 })
  const wanted = useRef(false)
  const active = state.active && rows.includes(state.active) ? state.active : rows[0]
  const selected = state.selected.filter((id) => rows.includes(id))
  const targets = active && !selected.includes(active) ? [active] : selected

  useLayoutEffect(() => {
    if (!wanted.current) return
    wanted.current = false
    document.getElementById(`${options.prefix}${active}`)?.focus()
  })

  const go = (id: string | undefined, how: 'only' | 'extend' | 'move' | 'toggle'): void => {
    if (!id) return
    wanted.current = true
    const anchor = state.anchor && rows.includes(state.anchor) ? state.anchor : active
    if (how === 'only') setState({ active: id, anchor: id, selected: [id] })
    if (how === 'move') setState({ ...state, active: id })
    if (how === 'toggle') {
      const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
      setState({ active: id, anchor: id, selected: next })
    }
    if (how === 'extend') {
      const [from, to] = [rows.indexOf(anchor), rows.indexOf(id)].sort((a, b) => a - b)
      setState({ active: id, anchor, selected: rows.slice(from, to + 1) })
    }
  }

  const menuAt = (id: string, x: number, y: number): void => {
    const ids = selected.includes(id) ? selected : [id]
    if (!selected.includes(id)) setState({ active: id, anchor: id, selected: [id] })
    show({ kind: 'menu', ids, pane: options.pane, x, y })
  }

  const onKeyDown = (event: React.KeyboardEvent, id: string): void => {
    const { key, ctrlKey, shiftKey, altKey } = event
    if (altKey) return
    const index = rows.indexOf(id)
    const how = shiftKey ? 'extend' : ctrlKey ? 'move' : 'only'
    const done = (): void => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (options.onKey?.(event, id)) return done()
    if (key === 'Enter') {
      done()
      return open(targets, ctrlKey ? (shiftKey ? 'column' : 'row') : 'tab', options.pane)
    }
    if (key === 'ContextMenu' || (key === 'F10' && shiftKey)) {
      done()
      const place = event.currentTarget.getBoundingClientRect()
      return menuAt(id, place.left + 24, place.bottom)
    }
    if (key === 'Delete') {
      done()
      return show({ kind: 'delete', ids: targets })
    }
    if (ctrlKey && key.toLowerCase() === 'a' && !shiftKey) {
      done()
      return setState({ active: id, anchor: rows[0], selected: rows })
    }
    if (key === ' ') {
      done()
      return go(id, 'toggle')
    }
    const to = {
      ArrowDown: rows[index + 1],
      ArrowUp: rows[index - 1],
      Home: rows[0],
      End: rows.at(-1),
      PageDown: rows[Math.min(index + 10, rows.length - 1)],
      PageUp: rows[Math.max(index - 10, 0)]
    }[key]
    if (to) {
      done()
      return go(to, how)
    }
    if (key.length === 1 && !ctrlKey) {
      done()
      const now = event.timeStamp
      typed.current = {
        text: (now - typed.current.at < 800 ? typed.current.text : '') + key,
        at: now
      }
      const text = typed.current.text.toLowerCase()
      const from = text.length > 1 ? index : index + 1
      const around = [...rows.slice(from), ...rows.slice(0, from)]
      go(
        around.find((row) => nameOf(row).toLowerCase().startsWith(text)),
        'only'
      )
    }
  }

  return {
    active,
    selected,
    targets,
    setActive: (id, focus) => {
      wanted.current = focus ?? false
      setState({ active: id, anchor: id, selected: [id] })
    },
    clear: () => setState({ active, selected: [] }),
    rowProps: (id) => ({
      id: `${options.prefix}${id}`,
      tabIndex: id === active ? 0 : -1,
      'aria-selected': selected.includes(id),
      onKeyDown: (event) => onKeyDown(event, id),
      onClick: (event) => go(id, event.shiftKey ? 'extend' : event.ctrlKey ? 'toggle' : 'only'),
      onDoubleClick: () => open([id], 'tab', options.pane),
      onContextMenu: (event) => {
        event.preventDefault()
        menuAt(id, event.clientX, event.clientY)
      }
    })
  }
}

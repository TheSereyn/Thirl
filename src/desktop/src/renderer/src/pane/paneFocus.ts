import { createContext, useContext, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Says whether the pane around a component has the focus: 0 when another pane has it. Any other number
 * says that it does, and a new number that the user came to it again.
 */
export const PaneTurn = createContext(0)

/** Tells whether the focus is somewhere in the pane around a component. */
export const PaneHasFocus = createContext<() => boolean>(() => false)

/**
 * Gives the focus to what the pane shows now, but never takes it from another pane. A pane that gets
 * its turn later focuses it then, unless the user came by focusing something in it.
 *
 * @param target What to focus. The text of a field is selected as well.
 * @param again Focuses it again when this changes.
 */
export function usePaneFocus(
  target: RefObject<{ focus: () => void } | null>,
  again?: unknown,
  enabled = true
): void {
  const turn = useContext(PaneTurn)
  const paneHasFocus = useContext(PaneHasFocus)
  const lastTurn = useRef<number>(undefined)
  // Before the page handles another key. A plain effect runs later, and a key in between is lost.
  useLayoutEffect(() => {
    const isArriving = lastTurn.current === 0 && turn > 0
    lastTurn.current = turn
    if (!turn || !enabled || (isArriving && paneHasFocus())) return
    const element = target.current
    if (element instanceof HTMLInputElement) element.select()
    else if (!(element instanceof HTMLElement && element.contains(document.activeElement))) {
      element?.focus()
    }
  }, [target, turn, again, enabled, paneHasFocus])
}

import { createContext, useContext, useLayoutEffect, type RefObject } from 'react'

/**
 * Says whether the tab around a component shows: 0 when another one does. Any other number says that it does, and a
 * new number that the user came to it again.
 */
export const TabTurn = createContext(0)

/**
 * Gives the focus to what the tab shows now, but never while another tab shows. A tab that gets its turn later focuses
 * it then.
 *
 * @param target What to focus. The text of a field is selected as well.
 * @param again Focuses it again when this changes.
 */
export function useTabFocus(
  target: RefObject<{ focus: () => void } | null>,
  again?: unknown,
  enabled = true
): void {
  const turn = useContext(TabTurn)
  // Before the page handles another key. A plain effect runs later, and a key in between is lost.
  useLayoutEffect(() => {
    if (!turn || !enabled) return
    const element = target.current
    if (element instanceof HTMLInputElement) element.select()
    else if (!(element instanceof HTMLElement && element.contains(document.activeElement))) {
      element?.focus()
    }
  }, [target, turn, again, enabled])
}

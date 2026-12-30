import { useEffect, useEffectEvent } from 'react'
import { letterOf } from '../terminal/keys'
import type { WorkspaceAction } from './workspace'

/**
 * The keys that work anywhere in the window, also in a terminal. But not while a dialog covers it.
 *
 * @param toggleHosts Shows or hides the saved hosts.
 */
export function useShortcuts(
  dispatch: (action: WorkspaceAction) => void,
  toggleHosts: () => void
): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const action = actionOf(event)
    if (!action) return
    // The page itself knows it first. React hears only later that a dialog closed, and would lose a key.
    if (document.querySelector('dialog:modal')) return
    event.preventDefault()
    event.stopPropagation()
    // A key that is held down moves on through the tabs, but opens or closes only one.
    if (event.repeat && action.type !== 'step') return
    if (action.type === 'toggleHosts') toggleHosts()
    else dispatch(action)
  })

  useEffect(() => {
    // Before the terminal, which would send the key to the host.
    const listener = (event: KeyboardEvent): void => onKeyDown(event)
    addEventListener('keydown', listener, { capture: true })
    return () => removeEventListener('keydown', listener, { capture: true })
  }, [])
}

function actionOf(event: KeyboardEvent): WorkspaceAction | { type: 'toggleHosts' } | undefined {
  const { ctrlKey, shiftKey, altKey, metaKey, code } = event
  if (!ctrlKey || altKey || metaKey) return undefined
  if (code === 'Tab') return { type: 'step', by: shiftKey ? -1 : 1 }
  if (!shiftKey) return undefined
  switch (letterOf(event)) {
    case 't':
      return { type: 'open' }
    case 'f':
      return { type: 'search' }
    case 'l':
      return { type: 'toggleHosts' }
    case 'w':
      return { type: 'close' }
    default:
      return undefined
  }
}

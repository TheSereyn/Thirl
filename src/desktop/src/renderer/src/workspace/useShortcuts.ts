import { useEffect, useEffectEvent } from 'react'
import { letterOf } from '../terminal/keys'
import type { WorkspaceAction } from './workspace'

/** The keys that work anywhere in the window, also in a terminal. */
export function useShortcuts(dispatch: (action: WorkspaceAction) => void): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const action = actionOf(event)
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    // A key that is held down moves on through the tabs, but opens or closes only one.
    if (!event.repeat || action.type === 'step') dispatch(action)
  })

  useEffect(() => {
    // Before the terminal, which would send the key to the host.
    const listener = (event: KeyboardEvent): void => onKeyDown(event)
    addEventListener('keydown', listener, { capture: true })
    return () => removeEventListener('keydown', listener, { capture: true })
  }, [])
}

function actionOf(event: KeyboardEvent): WorkspaceAction | undefined {
  const { ctrlKey, shiftKey, altKey, metaKey, code } = event
  if (!ctrlKey || altKey || metaKey) return undefined
  if (code === 'Tab') return { type: 'step', by: shiftKey ? -1 : 1 }
  if (!shiftKey) return undefined
  switch (letterOf(event)) {
    case 't':
      return { type: 'open' }
    case 'w':
      return { type: 'close' }
    default:
      return undefined
  }
}

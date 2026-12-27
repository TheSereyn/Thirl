// PROTOTYPE. What a variant adds to the panes, without passing it through every component.
import { createContext } from 'react'
import type { SessionView } from '../session/sessionView'
import type { VaultState } from './vault'

export interface Suggestions {
  field: React.ComponentProps<'input'>
  list: React.ReactNode
}

export const noSuggestions = (): Suggestions => ({ field: {}, list: null })

export const PaneExtras = createContext<{
  onSave: (pane: string, view: SessionView) => void
  useSuggestions: (text: string) => Suggestions
  /** For a prompt that asks for a password while one is saved, or that could be saved. */
  vault?: VaultState
  onUnlock?: () => void
  onSavePassword?: (address: string) => void
}>({ onSave: () => {}, useSuggestions: noSuggestions })

// PROTOTYPE. What a variant adds to the panes, without passing it through every component.
import { createContext } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { Destination } from '../../../shared/session'
import type { SessionView } from '../session/sessionView'

export interface StartPageProps {
  pane: string
  engine: EngineStatus
  view: SessionView
  problem?: string
  onConnect: (destination: Destination) => void
}

export interface Suggestions {
  field: React.ComponentProps<'input'>
  list: React.ReactNode
}

export const noSuggestions = (): Suggestions => ({ field: {}, list: null })

export const PaneExtras = createContext<{
  onSave: (pane: string, view: SessionView) => void
  /** What a pane without a session shows, in place of the new session panel. */
  StartPage?: React.ComponentType<StartPageProps>
  useSuggestions: (text: string) => Suggestions
}>({ onSave: () => {}, useSuggestions: noSuggestions })

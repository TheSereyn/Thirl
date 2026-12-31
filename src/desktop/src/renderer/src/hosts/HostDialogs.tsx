import type { SavedHost } from '../../../shared/hosts'
import { DeleteDialog } from './DeleteDialog'
import { HostDialog } from './HostDialog'
import type { Change, HostsState } from './useHosts'
import { titleOf } from './words'

/** What the user wants to do with the list, in a dialog. */
export type HostTask =
  | { type: 'add' }
  | { type: 'edit'; host: SavedHost }
  /** The id of the row that gets the focus once this one has gone. */
  | { type: 'delete'; host: SavedHost; next: string | undefined }

interface HostDialogsProps {
  task: HostTask
  state: HostsState
  /** Whether the engine is there. */
  ready: boolean
  /** Tells a screen reader what was saved. */
  say: (text: string) => void
  /** What the window has to say. */
  children: React.ReactNode
  onClose: () => void
}

function rowOf(id = ''): HTMLElement | null {
  return document.querySelector(`[data-row="${CSS.escape(id)}"]`)
}

/** The dialog for what the user does with the list. */
export function HostDialogs(props: HostDialogsProps): React.JSX.Element {
  const { task, state, ready, say, children, onClose } = props

  const saying = async (change: Change, text: string): Change => {
    const result = await change
    if (result.ok) say(text)
    return result
  }

  switch (task.type) {
    case 'add':
    case 'edit': {
      const host = task.type === 'edit' ? task.host : undefined
      return (
        <HostDialog
          host={host}
          ready={ready}
          onSave={(details) =>
            saying(
              host ? state.change(host.id, details) : state.add(details),
              `Saved ${titleOf(details)}.`
            )
          }
          onClose={onClose}
        >
          {children}
        </HostDialog>
      )
    }
    case 'delete': {
      const { host, next } = task
      return (
        <DeleteDialog
          name={titleOf(host)}
          onDelete={() => saying(state.remove(host.id), `Deleted ${titleOf(host)}.`)}
          onClose={() => {
            onClose()
            // The browser gives the focus back to the row, unless that has gone.
            if (!rowOf(host.id)) rowOf(next)?.focus()
          }}
        >
          {children}
        </DeleteDialog>
      )
    }
  }
}

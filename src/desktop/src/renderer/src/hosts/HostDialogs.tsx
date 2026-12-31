import type { SavedHost } from '../../../shared/hosts'
import { focusHosts, rowOf } from './focusHosts'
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

/** The dialog for what the user does with the list. */
export function HostDialogs(props: HostDialogsProps): React.JSX.Element {
  const { task, state, ready, say, children, onClose } = props

  /** The browser gives the focus back to the row of the host, unless that has gone. */
  const close = (id: string, next?: string): void => {
    onClose()
    if (!rowOf(id)) focusHosts(next)
  }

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
          onClose={() => (host ? close(host.id) : onClose())}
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
          onClose={() => close(host.id, next)}
        >
          {children}
        </DeleteDialog>
      )
    }
  }
}

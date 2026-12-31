import type { SavedHost } from '../../../shared/hosts'
import { DeleteDialog } from './DeleteDialog'
import { focusHosts, rowOf } from './focusHosts'
import { FolderDialog } from './FolderDialog'
import { HostDialog } from './HostDialog'
import { countHosts, foldersIn, type FolderPlace, type Place } from './tree'
import type { Change, HostsState } from './useHosts'
import { describeHolding, titleOf } from './words'

/**
 * What the user wants to do with the list, in a dialog. For a deletion, next is the id of the row that gets the focus
 * afterwards.
 */
export type HostTask =
  /** At the top, or in a folder. */
  | { type: 'add'; folderId?: string }
  | { type: 'edit'; host: SavedHost }
  | { type: 'delete'; host: SavedHost; next: string | undefined }
  | { type: 'addFolder'; around?: FolderPlace }
  | { type: 'renameFolder'; place: FolderPlace }
  | { type: 'deleteFolder'; place: FolderPlace; next: string | undefined }

interface HostDialogsProps {
  task: HostTask
  state: HostsState
  tree: Place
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
  const { task, state, tree, ready, say, children, onClose } = props

  /** The browser gives the focus back to the row that the task was about, unless that has gone or moved. */
  const close = (id: string, next?: string): void => {
    onClose()
    const isBack = rowOf(id)?.parentElement?.contains(document.activeElement)
    if (!isBack) focusHosts(rowOf(id) ? id : next)
  }

  const saying = async (change: Change, text: string): Change => {
    const result = await change
    if (result.ok) say(text)
    return result
  }

  switch (task.type) {
    case 'add':
      return (
        <HostDialog
          folders={foldersIn(tree)}
          folderId={task.folderId}
          ready={ready}
          onSave={(details) => saying(state.add(details), `Saved ${titleOf(details)}.`)}
          onClose={onClose}
        >
          {children}
        </HostDialog>
      )
    case 'edit': {
      const { host } = task
      return (
        <HostDialog
          host={host}
          folders={foldersIn(tree)}
          ready={ready}
          onSave={(details) => saying(state.change(host.id, details), `Saved ${titleOf(details)}.`)}
          onClose={() => close(host.id)}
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
    case 'addFolder':
      return (
        <FolderDialog
          title="New folder"
          name=""
          around={task.around?.path}
          onSave={(name) => saying(state.addFolder(name, task.around?.folder.id), `Saved ${name}.`)}
          onClose={onClose}
        >
          {children}
        </FolderDialog>
      )
    case 'renameFolder': {
      const { id, name } = task.place.folder
      return (
        <FolderDialog
          title="Rename folder"
          name={name}
          onSave={(name) => saying(state.renameFolder(id, name), `Saved ${name}.`)}
          onClose={() => close(id)}
        >
          {children}
        </FolderDialog>
      )
    }
    case 'deleteFolder': {
      const { place, next } = task
      const { id, name } = place.folder
      return (
        <DeleteDialog
          name={name}
          holding={describeHolding(countHosts(place), foldersIn(place).length)}
          onDelete={() => saying(state.removeFolder(id), `Deleted ${name}.`)}
          onClose={() => close(id, next)}
        >
          {children}
        </DeleteDialog>
      )
    }
  }
}

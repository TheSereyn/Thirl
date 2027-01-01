import type { HostDetails, SavedHost } from '../../../shared/hosts'
import type { Destination } from '../../../shared/session'
import { destinationOf, isSameSession, type HostLink } from '../session/sessionView'
import { DeleteDialog } from './DeleteDialog'
import { focusHosts, rowOf } from './focusHosts'
import { FolderDialog } from './FolderDialog'
import { HostDialog } from './HostDialog'
import { MoveFolderDialog } from './MoveFolderDialog'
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
  /** Makes a host of a session, which then belongs to it. */
  | {
      type: 'save'
      session: Destination
      onSaved: (host: HostLink) => void
    }
  | { type: 'edit'; host: SavedHost }
  | { type: 'delete'; host: SavedHost; next: string | undefined }
  | { type: 'addFolder'; around?: FolderPlace }
  | { type: 'renameFolder'; place: FolderPlace }
  | { type: 'moveFolder'; place: FolderPlace }
  | { type: 'deleteFolder'; place: FolderPlace; next: string | undefined }

interface HostDialogsProps {
  task: HostTask
  state: HostsState
  tree: Place
  /** Opens a folder, and those around it, so that the user sees what comes there. */
  onReveal: (folder: string) => void
  /** Gets a host that the user changed in a way that an open session cannot take over. */
  onEdited: (host: SavedHost) => void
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
  const { task, state, tree, onReveal, onEdited, ready, say, children, onClose } = props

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

  /** For a host that can go into a folder. */
  const placing = async (change: Change, details: HostDetails): Change => {
    const result = await saying(change, `Saved ${titleOf(details)}.`)
    if (result.ok && details.folderId !== undefined) onReveal(details.folderId)
    return result
  }

  switch (task.type) {
    case 'add':
      return (
        <HostDialog
          folders={foldersIn(tree)}
          folderId={task.folderId}
          ready={ready}
          onSave={(details, newPassword) => placing(state.add(details, newPassword), details)}
          onClose={() => (task.folderId === undefined ? onClose() : close(task.folderId))}
        >
          {children}
        </HostDialog>
      )
    case 'save':
      return (
        <HostDialog
          session={task.session}
          folders={foldersIn(tree)}
          ready={ready}
          onSave={async (details, newPassword) => {
            const result = await placing(state.add(details, newPassword), details)
            const host = result.ok ? result.value.hosts.at(-1) : undefined
            // With another address, it is not where the session is.
            const { kind, address } = task.session
            const isSame = host?.kind === kind && host.address === address
            if (isSame) {
              const details = destinationOf(task.session)
              task.onSaved({ id: host.id, name: host.name, details })
            }
            return result
          }}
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
          onSave={async (details, newPassword) => {
            const changing = state.change(host.id, details, newPassword)
            const result = await placing(changing, details)
            const saved = result.ok && result.value.hosts.find(({ id }) => id === host.id)
            if (saved && !isSameSession(host, saved)) onEdited(saved)
            return result
          }}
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
          onClose={() => (task.around ? close(task.around.folder.id) : onClose())}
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
    case 'moveFolder': {
      const { id, name } = task.place.folder
      return (
        <MoveFolderDialog
          folder={task.place.folder}
          folders={foldersIn(tree)}
          onMove={async (parentId) => {
            const result = await saying(state.moveFolder(id, parentId), `Moved ${name}.`)
            if (result.ok && parentId !== undefined) onReveal(parentId)
            return result
          }}
          onClose={() => close(id)}
        >
          {children}
        </MoveFolderDialog>
      )
    }
    case 'deleteFolder': {
      const { next } = task
      const { id, name } = task.place.folder
      // As it is now, because something else can have changed it.
      const place = foldersIn(tree).find(({ folder }) => folder.id === id) ?? task.place
      return (
        <DeleteDialog
          name={name}
          holding={describeHolding(countHosts(place), foldersIn(place).length)}
          onDelete={() => saying(state.removeFolder(place), `Deleted ${name}.`)}
          onClose={() => close(id, next)}
        >
          {children}
        </DeleteDialog>
      )
    }
  }
}

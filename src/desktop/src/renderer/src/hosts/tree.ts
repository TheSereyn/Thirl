import type { Folder, HostList, SavedHost } from '../../../shared/hosts'
import { titleOf } from './words'

/** The hosts and folders in one place, each sorted by name. */
export interface Place {
  folders: FolderPlace[]
  hosts: SavedHost[]
}

export interface FolderPlace extends Place {
  folder: Folder
  /** Its name after those of the folders around it. */
  path: string
}

/** As people sort: capitals do not matter, and web-2 comes before web-10. */
const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** For sorting hosts by what the list calls them. */
export function byTitle(one: SavedHost, other: SavedHost): number {
  return compare(titleOf(one), titleOf(other)) || compare(one.address, other.address)
}

export function treeOf({ hosts, folders }: HostList): Place {
  const hostsIn = Map.groupBy(hosts, ({ folderId }) => folderId)
  const foldersIn = Map.groupBy(folders, ({ parentId }) => parentId)

  const placeOf = (id: string | undefined, around: string): Place => ({
    folders: (foldersIn.get(id) ?? [])
      .toSorted((one, other) => compare(one.name, other.name))
      .map((folder) => {
        const path = around + folder.name
        return { folder, path, ...placeOf(folder.id, `${path} / `) }
      }),
    hosts: (hostsIn.get(id) ?? []).toSorted(byTitle)
  })
  return placeOf(undefined, '')
}

/** Every folder in a place, also those inside others, from top to bottom. */
export function foldersIn({ folders }: Place): FolderPlace[] {
  return folders.flatMap((folder) => [folder, ...foldersIn(folder)])
}

/** The id of a folder, or nothing when it has gone, because something else can have deleted it. */
export function existingFolderId(
  folders: FolderPlace[],
  id: string | undefined
): string | undefined {
  return folders.find(({ folder }) => folder.id === id)?.folder.id
}

/** The ids of a folder in a place and of those around it. */
export function pathTo(place: Place, id: string): string[] {
  return foldersIn(place)
    .filter((around) => [around, ...foldersIn(around)].some(({ folder }) => folder.id === id))
    .map(({ folder }) => folder.id)
}

/** How many hosts a place holds, also in the folders inside it. */
export function countHosts(place: Place): number {
  return [place, ...foldersIn(place)].reduce((count, { hosts }) => count + hosts.length, 0)
}

/** The ids of the rows for a place, from top to bottom. */
export function rowsIn({ folders, hosts }: Place, closed: ReadonlySet<string>): string[] {
  const inFolders = folders.flatMap((place) => {
    const { id } = place.folder
    return [id, ...(closed.has(id) ? [] : rowsIn(place, closed))]
  })
  return [...inFolders, ...hosts.map(({ id }) => id)]
}

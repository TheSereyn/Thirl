import type { SavedHost } from '../../../shared/hosts'
import { byTitle, foldersIn, type Place } from './tree'
import { titleOf } from './words'

export interface FoundHost {
  host: SavedHost
  /** The names of the folders around it. Empty at the top. */
  path: string
}

/**
 * The hosts that have every word of the text somewhere in their name, address, folders or notes. Those that have them
 * all in what the list calls them come first.
 */
export function findHosts(tree: Place, text: string): FoundHost[] {
  const words = plain(text).split(/\s+/).filter(Boolean)
  const hasWords = (parts: string[]): boolean => {
    const all = plain(parts.join('\n'))
    return words.every((word) => all.includes(word))
  }

  const found = [{ path: '', hosts: tree.hosts }, ...foldersIn(tree)]
    .flatMap(({ path, hosts }) => hosts.map((host) => ({ host, path })))
    .filter(({ host, path }) => hasWords([host.name, host.address, path, host.notes]))
    .toSorted((one, other) => byTitle(one.host, other.host))
  const { named = [], others = [] } = Object.groupBy(found, ({ host }) =>
    hasWords([titleOf(host)]) ? 'named' : 'others'
  )
  return [...named, ...others]
}

/** Without capitals and accents, which people leave out when they search. */
function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

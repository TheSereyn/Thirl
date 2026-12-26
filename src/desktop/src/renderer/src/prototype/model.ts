// PROTOTYPE. Throwaway code for "How the library, search and connection editor look and behave".
import {
  defaultLine,
  type Destination,
  type LineSettings,
  type SessionKind
} from '../../../shared/session'

export interface Connection {
  id: string
  name: string
  kind: SessionKind
  /** The host, or the serial port. */
  host: string
  port: number
  username: string
  line: LineSettings
  notes: string
  tags: string[]
  /** Undefined at the top level. */
  folder?: string
}

export interface Folder {
  id: string
  name: string
  parent?: string
}

export interface Library {
  connections: Connection[]
  folders: Folder[]
  /** What the last deletion took away. */
  deleted?: { text: string; connections: Connection[]; folders: Folder[] }
}

export const defaultPorts: Record<SessionKind, number> = { ssh: 22, telnet: 23, serial: 0 }
export const deepest = 10

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export const same = (a: string, b: string): boolean => order.compare(a, b) === 0

export const isFolderId = (id: string): boolean => id.startsWith('f')

let count = 0
export const newId = (kind: 'c' | 'f'): string => `${kind}-new-${++count}`

export function blank(folder?: string): Connection {
  return {
    id: '',
    name: '',
    kind: 'ssh',
    host: '',
    port: 22,
    username: '',
    line: defaultLine,
    notes: '',
    tags: [],
    folder
  }
}

export function addressOf({ kind, host, port, username }: Connection): string {
  if (kind === 'serial') return host
  const shown = host.includes(':') ? `[${host}]` : host
  const at = kind === 'ssh' && username ? `${username}@` : ''
  return `${at}${port === defaultPorts[kind] ? host : `${shown}:${port}`}`
}

export const titleOf = (connection: Connection): string => connection.name || addressOf(connection)

export function destinationFor(connection: Connection): Destination {
  const { kind, line } = connection
  return { kind, address: addressOf(connection), ...(kind === 'serial' ? { line } : {}) }
}

/** What an address in quick connect means as a connection. */
export function connectionFrom({ kind, address, line }: Destination): Connection {
  const made = { ...blank(), kind, port: defaultPorts[kind], line: line ?? defaultLine }
  if (kind === 'serial') return { ...made, host: address }
  const at = address.lastIndexOf('@')
  const rest = address.slice(at + 1)
  const [, host, port] = /^\[?(.*?)\]?(?::(\d+))?$/.exec(rest) ?? ['', rest, undefined]
  const isPlainV6 = !rest.startsWith('[') && rest.split(':').length > 2
  return {
    ...made,
    username: at > 0 ? address.slice(0, at) : '',
    host: isPlainV6 ? rest : host,
    port: port && !isPlainV6 ? Number(port) : made.port
  }
}

export function pathOf(library: Library, folder?: string): Folder[] {
  const found = library.folders.find(({ id }) => id === folder)
  return found ? [...pathOf(library, found.parent), found] : []
}

export const pathText = (library: Library, folder?: string): string =>
  pathOf(library, folder)
    .map(({ name }) => name)
    .join(' / ')

export function foldersIn(library: Library, parent?: string): Folder[] {
  return library.folders
    .filter((folder) => folder.parent === parent)
    .sort((a, b) => order.compare(a.name, b.name))
}

export function sorted(connections: Connection[]): Connection[] {
  return [...connections].sort((a, b) => order.compare(titleOf(a), titleOf(b)))
}

export function directlyIn(library: Library, folder?: string): Connection[] {
  return sorted(library.connections.filter((connection) => connection.folder === folder))
}

/** A folder and every folder in it. */
export function withSubfolders(library: Library, folder: string): string[] {
  return [folder, ...foldersIn(library, folder).flatMap(({ id }) => withSubfolders(library, id))]
}

export function allIn(library: Library, folder: string): Connection[] {
  return [
    ...foldersIn(library, folder).flatMap(({ id }) => allIn(library, id)),
    ...directlyIn(library, folder)
  ]
}

/** The connections that a selection of folders and connections stands for. */
export function resolve(library: Library, ids: string[]): Connection[] {
  const found = ids.flatMap((id) =>
    isFolderId(id) ? allIn(library, id) : library.connections.filter((each) => each.id === id)
  )
  return [...new Set(found)]
}

export function tagsOf(library: Library): { tag: string; uses: number }[] {
  const uses = new Map<string, number>()
  for (const { tags } of library.connections) {
    for (const tag of tags) uses.set(tag, (uses.get(tag) ?? 0) + 1)
  }
  return [...uses].map(([tag, uses]) => ({ tag, uses })).sort((a, b) => order.compare(a.tag, b.tag))
}

/** All words must match, each in any field. A match in the name comes first. */
export function search(library: Library, text: string, among = library.connections): Connection[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = among.filter((connection) => {
    const { kind, host, username, tags, notes, name } = connection
    const all = [name, host, addressOf(connection), username, ...tags, kind, notes]
    const fields = `${all.join('\n')}\n${pathText(library, connection.folder)}`.toLowerCase()
    return words.every((word) => fields.includes(word))
  })
  const isNamed = (connection: Connection): boolean =>
    words.every((word) => titleOf(connection).toLowerCase().includes(word))
  const list = sorted(found)
  return words.length ? [...list.filter(isNamed), ...list.filter((each) => !isNamed(each))] : list
}

export const countText = (count: number): string =>
  `${count} ${count === 1 ? 'connection' : 'connections'}`

export function describeSelection(library: Library, ids: string[]): string {
  if (ids.length === 1) {
    const folder = library.folders.find(({ id }) => id === ids[0])
    const connection = library.connections.find(({ id }) => id === ids[0])
    return folder ? `“${folder.name}”` : connection ? `“${titleOf(connection)}”` : ''
  }
  const folders = ids.filter(isFolderId).length
  const parts = [
    folders && `${folders} ${folders === 1 ? 'folder' : 'folders'}`,
    ids.length - folders && countText(ids.length - folders)
  ]
  return parts.filter(Boolean).join(' and ')
}

/** Why folders and connections cannot go somewhere. */
export function refuseMove(library: Library, ids: string[], to?: string): string | undefined {
  const levels = (id: string): number =>
    1 + Math.max(0, ...foldersIn(library, id).map((folder) => levels(folder.id)))
  for (const folder of library.folders.filter(({ id }) => ids.includes(id))) {
    if (to && withSubfolders(library, folder.id).includes(to)) {
      return `“${folder.name}” cannot go into itself.`
    }
    const taken = foldersIn(library, to).some(
      (other) => other.id !== folder.id && same(other.name, folder.name)
    )
    if (taken) return `There is a folder called “${folder.name}” there already.`
    if (pathOf(library, to).length + levels(folder.id) > deepest) {
      return `Folders can be ${deepest} deep, and “${folder.name}” would go past that.`
    }
  }
  return undefined
}

export type LibraryChange =
  | { type: 'save'; connection: Connection }
  | { type: 'saveFolder'; folder: Folder }
  | { type: 'move'; ids: string[]; to?: string }
  | { type: 'tag'; ids: string[]; add: string[]; remove: string[] }
  | { type: 'delete'; ids: string[] }
  | { type: 'undo' }
  | { type: 'replace'; library: Library }

export function changeLibrary(last: Library, action: LibraryChange): Library {
  switch (action.type) {
    case 'save': {
      const { connection } = action
      const rest = last.connections.filter(({ id }) => id !== connection.id)
      return { ...last, connections: [...rest, connection] }
    }
    case 'saveFolder': {
      const rest = last.folders.filter(({ id }) => id !== action.folder.id)
      return { ...last, folders: [...rest, action.folder] }
    }
    case 'move':
      return {
        ...last,
        connections: last.connections.map((each) =>
          action.ids.includes(each.id) ? { ...each, folder: action.to } : each
        ),
        folders: last.folders.map((each) =>
          action.ids.includes(each.id) ? { ...each, parent: action.to } : each
        )
      }
    case 'tag': {
      const chosen = new Set(resolve(last, action.ids))
      return {
        ...last,
        connections: last.connections.map((each) => {
          if (!chosen.has(each)) return each
          const kept = each.tags.filter((tag) => !action.remove.includes(tag))
          return { ...each, tags: [...new Set([...kept, ...action.add])] }
        })
      }
    }
    case 'delete': {
      const gone = new Set(resolve(last, action.ids))
      const folders = new Set(
        action.ids.filter(isFolderId).flatMap((id) => withSubfolders(last, id))
      )
      return {
        connections: last.connections.filter((each) => !gone.has(each)),
        folders: last.folders.filter(({ id }) => !folders.has(id)),
        deleted: {
          text: `Deleted ${describeSelection(last, action.ids)}`,
          connections: [...gone],
          folders: last.folders.filter(({ id }) => folders.has(id))
        }
      }
    }
    case 'undo':
      return last.deleted
        ? {
            connections: [...last.connections, ...last.deleted.connections],
            folders: [...last.folders, ...last.deleted.folders]
          }
        : last
    case 'replace':
      return action.library
  }
}

export const emptyLibrary: Library = { connections: [], folders: [] }

type Seed = [name: string, host: string, tags?: string[], more?: Partial<Connection>]

function build(tree: Record<string, Seed[]>): Library {
  const folders: Folder[] = []
  const connections: Connection[] = []
  for (const [path, seeds] of Object.entries(tree)) {
    let parent: string | undefined
    for (const name of path.split('/').filter(Boolean)) {
      let folder = folders.find((each) => each.name === name && each.parent === parent)
      if (!folder) folders.push((folder = { id: `f${folders.length + 1}`, name, parent }))
      parent = folder.id
    }
    for (const [name, host, tags = [], more = {}] of seeds) {
      const id = `c${connections.length + 1}`
      const port = defaultPorts[more.kind ?? 'ssh']
      connections.push({ ...blank(parent), id, name, host, tags, port, ...more })
    }
  }
  return { folders, connections }
}

const admin = { username: 'admin' }
const deploy = { username: 'deploy' }
const small: Record<string, Seed[]> = {
  '': [
    ['Jump box', 'bastion.example.net', ['prod'], { username: 'ops', port: 2222 }],
    ['', '192.0.2.77'],
    ['Lab console', '/dev/ttyUSB0', ['console'], { kind: 'serial', notes: 'Blue cable.' }]
  ],
  'London/Switches': [
    ['core-1', '10.1.0.1', ['core', 'prod'], admin],
    ['core-2', '10.1.0.2', ['core', 'prod'], admin],
    ['access-1', '10.1.1.1', ['access'], admin],
    ['access-2', '10.1.1.2', ['access'], admin],
    [
      'access-10',
      '10.1.1.10',
      ['access'],
      { ...admin, notes: 'Replaced in March, spare in rack 4.' }
    ]
  ],
  'London/Console servers': [
    ['con-1', '10.1.9.1', ['console'], { kind: 'telnet', port: 2001 }],
    ['con-2', '10.1.9.1', ['console'], { kind: 'telnet', port: 2002 }]
  ],
  London: [['fw-1', '10.1.0.254', ['firewall', 'prod'], admin]],
  'Leeds/Switches': [
    ['core-1', '10.2.0.1', ['core', 'prod'], admin],
    ['access-1', '10.2.1.1', ['access'], admin]
  ],
  Web: [
    ['web-1', 'web-1.example.net', ['web', 'prod'], deploy],
    ['web-2', 'web-2.example.net', ['web', 'prod'], deploy],
    ['web-10', 'web-10.example.net', ['web', 'staging'], deploy],
    ['db-1', 'db-1.example.net', ['database', 'prod'], { username: 'postgres' }]
  ]
}

function large(): Record<string, Seed[]> {
  const tree: Record<string, Seed[]> = { ...small }
  const sites = ['Bristol', 'Cardiff', 'Dublin', 'Glasgow', 'Manchester', 'Newcastle', 'Norwich']
  sites.forEach((site, index) => {
    const net = `10.${index + 10}`
    const seeds = (prefix: string, count: number, third: number, tag: string): Seed[] =>
      Array.from({ length: count }, (_, i) => [
        `${site.slice(0, 3).toLowerCase()}-${prefix}-${i + 1}`,
        `${net}.${third}.${i + 1}`,
        [tag, i % 3 ? 'prod' : 'staging'],
        admin
      ])
    tree[`${site}/Network/Switches`] = seeds('sw', 32, 1, 'access')
    tree[`${site}/Network/Routers`] = seeds('rt', 6, 2, 'core')
    tree[`${site}/Servers`] = seeds('srv', 16, 3, 'web')
  })
  return tree
}

export const libraries = {
  empty: () => emptyLibrary,
  small: () => build(small),
  large: () => build(large())
}
export type LibrarySize = keyof typeof libraries

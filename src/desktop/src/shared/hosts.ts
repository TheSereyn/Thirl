import type { Destination } from './session'

/** The most characters that each can have. */
export const longestHostName = 100
export const longestNotes = 10_000
export const longestFolderName = 100

/** What the user says about a host to save it. There is no place for a password, only for the id of a saved one. */
export interface HostDetails extends Destination {
  /** Can be empty, and need not be unique. */
  name: string
  /** Can be empty. */
  notes: string
  /** The folder that it is in. Without it, it is at the top. */
  folderId?: string
}

export interface SavedHost extends HostDetails {
  /** Tells it from the others, which can have the same details. */
  id: string
}

export interface Folder {
  id: string
  /** No other folder in the same place has it, also not in other capitals. */
  name: string
  /** The folder that it is in. Without it, it is at the top. */
  parentId?: string
}

/** Everything that the user saved. A new host comes last. */
export interface HostList {
  hosts: SavedHost[]
  folders: Folder[]
}

export interface StoredHosts extends HostList {
  /** The file with the hosts is damaged, so the list is empty. */
  isDamaged: boolean
  /** The ids of the hosts whose address could hold a password. The list has it no more. */
  passwordsRemovedFrom: string[]
  /** The file could not be saved without those passwords. */
  arePasswordsStillInFile: boolean
}

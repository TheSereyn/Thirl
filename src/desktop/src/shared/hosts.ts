import type { Destination } from './session'

/** The most characters that each can have. */
export const longestHostName = 100
export const longestNotes = 10_000

/** What the user says about a host to save it. There is no place for a password. */
export interface HostDetails extends Destination {
  /** Can be empty, and need not be unique. */
  name: string
  /** Can be empty. */
  notes: string
}

export interface SavedHost extends HostDetails {
  /** Tells it from the others, which can have the same details. */
  id: string
}

export interface StoredHosts {
  hosts: SavedHost[]
  /** The file with the hosts is damaged or cannot be opened, so the list is empty. */
  isUnreadable: boolean
}

export const vaultStates = ['none', 'closed', 'open', 'damaged', 'newer', 'unavailable'] as const

/** Whether the saved passwords can be used now. `none` when nobody has saved one yet, and `newer` when a newer Thirl did. */
export type VaultState = (typeof vaultStates)[number]

/** A password in the vault. The password itself never leaves the engine. */
export interface SavedPassword {
  id: string
  /** What the user calls it. No other one has it, also not in other capitals. */
  name: string
  /** A host refused it, so Thirl asks before it sends it again. */
  wasRefused: boolean
}

/** A password to save with a host. */
export interface NewPassword {
  text: string
  /** What to call it. Without it, it is called after the address. */
  name?: string
}

export const longestPasswordName = 600
export const shortestMasterPassword = 12
export const longestMasterPassword = 1024
export const longestPassword = 4096

export const vaultStates = ['none', 'closed', 'open', 'damaged', 'newer', 'unavailable'] as const

/** Whether the saved passwords can be used now. `none` when nobody has saved one yet, and `newer` when a newer Thirl did. */
export type VaultState = (typeof vaultStates)[number]

export const shortestMasterPassword = 12
export const longestMasterPassword = 1024
export const longestPassword = 4096

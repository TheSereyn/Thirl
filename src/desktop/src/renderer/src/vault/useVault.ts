import { useCallback, useEffect, useState } from 'react'
import { errorCodes, type Result } from '../../../shared/result'
import type { SavedPassword, VaultState } from '../../../shared/vault'

interface Vault {
  /** Undefined until it is known. */
  state: VaultState | undefined
  /** What is in it, while it is open. */
  passwords: SavedPassword[]
  /** Looks again, because another running copy of Thirl can have changed the file. */
  refresh: () => void
}

/**
 * How the vault is, as long as the component shows.
 *
 * @param ready Whether the engine is there, because it keeps the vault.
 */
export function useVault(ready: boolean): Vault {
  const [vault, setVault] = useState<Omit<Vault, 'refresh'>>({ state: undefined, passwords: [] })

  const refresh = useCallback((): void => {
    readVault()
      .then(setVault)
      .catch((error) => {
        console.error('The vault could not be read:', error)
        setVault({ state: 'unavailable', passwords: [] })
      })
  }, [])

  useEffect(() => {
    if (!ready) return
    refresh()
    return window.api.vault.onChange(refresh)
  }, [ready, refresh])

  return { ...vault, refresh }
}

async function readVault(): Promise<Omit<Vault, 'refresh'>> {
  const state = await window.api.vault.read()
  if (!state.ok) return { state: 'unavailable', passwords: [] }
  if (state.value !== 'open') return { state: state.value, passwords: [] }
  const list = await window.api.vault.listPasswords()
  if (list.ok) return { state: 'open', passwords: list.value }
  // The contents can be damaged although the master password was right. Or it was closed just now.
  if (list.code === errorCodes.vaultClosed) return { state: 'closed', passwords: [] }
  const isDamaged = list.code === errorCodes.vaultDamaged
  return { state: isDamaged ? 'damaged' : 'unavailable', passwords: [] }
}

/** Makes or unlocks the vault, unless it is open. For any other state, the engine then says what is wrong. */
export async function openVault(
  state: VaultState | undefined,
  masterPassword: string
): Promise<Result<void>> {
  if (state === 'none') return window.api.vault.create(masterPassword)
  if (state === 'closed') return window.api.vault.unlock(masterPassword)
  return { ok: true, value: undefined }
}

import { useCallback, useEffect, useState } from 'react'
import type { Result } from '../../../shared/result'
import type { VaultState } from '../../../shared/vault'

interface Vault {
  /** Undefined until it is known. */
  state: VaultState | undefined
  /** Looks again, because another running copy of Thirl can have changed the file. */
  refresh: () => void
}

/**
 * How the vault is, as long as the component shows.
 *
 * @param ready Whether the engine is there, because it keeps the vault.
 */
export function useVault(ready: boolean): Vault {
  const [state, setState] = useState<VaultState>()

  const refresh = useCallback((): void => {
    window.api.vault
      .read()
      .then((result) => setState(result.ok ? result.value : 'unavailable'))
      .catch((error) => {
        console.error('The vault could not be read:', error)
        setState('unavailable')
      })
  }, [])

  useEffect(() => {
    if (!ready) return
    refresh()
    return window.api.vault.onChange(refresh)
  }, [ready, refresh])

  return { state, refresh }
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

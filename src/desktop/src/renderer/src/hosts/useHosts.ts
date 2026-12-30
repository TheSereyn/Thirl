import { useCallback, useEffect, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { HostDetails, SavedHost } from '../../../shared/hosts'
import type { Result } from '../../../shared/result'

export interface HostsState {
  /** Undefined until the engine has read them. */
  hosts: SavedHost[] | undefined
  /** The file is damaged or cannot be opened, and nothing was saved since. */
  isUnreadable: boolean
  add: (details: HostDetails) => Promise<Result<SavedHost[]>>
}

/** @param engine How the engine is doing, because it keeps the hosts. */
export function useHosts(engine: EngineStatus['state']): HostsState {
  const [hosts, setHosts] = useState<SavedHost[]>()
  const [isUnreadable, setUnreadable] = useState(false)

  useEffect(() => {
    if (engine !== 'running') return
    window.api.hosts
      .read()
      .then((result) => {
        setHosts(result.ok ? result.value.hosts : [])
        setUnreadable(!result.ok || result.value.isUnreadable)
      })
      .catch(console.error)
  }, [engine])

  const add = useCallback(async (details: HostDetails) => {
    const result = await window.api.hosts.add(details)
    if (result.ok) {
      setHosts(result.value)
      setUnreadable(false)
    }
    return result
  }, [])

  return { hosts, isUnreadable, add }
}

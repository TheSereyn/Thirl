import { useCallback, useEffect, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { HostDetails, SavedHost } from '../../../shared/hosts'
import type { Result } from '../../../shared/result'

/** Why the list is empty although there can be saved hosts. */
export type HostsProblem = 'damaged' | 'unavailable'

export interface HostsState {
  /** Undefined until the engine has read them. */
  hosts: SavedHost[] | undefined
  /** Until something is saved. */
  problem: HostsProblem | undefined
  add: (details: HostDetails) => Promise<Result<SavedHost[]>>
}

/** @param engine How the engine is doing, because it keeps the hosts. */
export function useHosts(engine: EngineStatus['state']): HostsState {
  const [hosts, setHosts] = useState<SavedHost[]>()
  const [problem, setProblem] = useState<HostsProblem>()

  useEffect(() => {
    if (engine !== 'running') return
    window.api.hosts
      .read()
      .then((result) => {
        setHosts(result.ok ? result.value.hosts : [])
        if (!result.ok) setProblem('unavailable')
        else setProblem(result.value.isDamaged ? 'damaged' : undefined)
      })
      .catch((error) => {
        console.error('The hosts could not be read:', error)
        setHosts([])
        setProblem('unavailable')
      })
  }, [engine])

  const add = useCallback(async (details: HostDetails) => {
    const result = await window.api.hosts.add(details)
    if (result.ok) {
      setHosts(result.value)
      setProblem(undefined)
    }
    return result
  }, [])

  return { hosts, problem, add }
}

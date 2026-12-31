import { useEffect, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { HostDetails, SavedHost } from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'

/** Why the list is empty although there can be saved hosts. */
export type HostsProblem = 'damaged' | 'unavailable'

/** What a change returns. The list has it already. */
export type Change = Promise<Result<SavedHost[]>>

export interface HostsState {
  /** Undefined until the engine has read them. */
  hosts: SavedHost[] | undefined
  /** Until something is saved. */
  problem: HostsProblem | undefined
  add: (details: HostDetails) => Change
  change: (id: string, details: HostDetails) => Change
  remove: (id: string) => Change
}

/** @param engine How the engine is doing, because it keeps the hosts. */
export function useHosts(engine: EngineStatus['state']): HostsState {
  const [hosts, setHosts] = useState<SavedHost[]>()
  const [problem, setProblem] = useState<HostsProblem>()

  /** Goes up to read them again. */
  const [round, setRound] = useState(0)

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
  }, [engine, round])

  const take = async (change: Change): Change => {
    const result = await change
    if (result.ok) {
      setHosts(result.value)
      setProblem(undefined)
    } else if (result.code === errorCodes.unknownHost) {
      // Something else changed the list.
      setRound((last) => last + 1)
    }
    return result
  }

  return {
    hosts,
    problem,
    add: (details) => take(window.api.hosts.add(details)),
    change: (id, details) => take(window.api.hosts.change(id, details)),
    remove: (id) => take(window.api.hosts.delete(id))
  }
}

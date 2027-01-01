import { useCallback, useEffect, useState } from 'react'
import type { EngineStatus } from '../../../shared/engineStatus'
import type { HostDetails, HostList } from '../../../shared/hosts'
import { errorCodes, type Result } from '../../../shared/result'
import type { NewPassword } from '../../../shared/vault'
import { countHosts, foldersIn, type FolderPlace } from './tree'
import type { PasswordRemoval } from './words'

/** Why the list is empty although there can be saved hosts. */
export type HostsProblem = 'damaged' | 'unavailable'

/** What a change returns. The list has it already. */
export type Change = Promise<Result<HostList>>

export interface HostsState {
  /** Undefined until the engine has read them. */
  list: HostList | undefined
  /** Until something is saved. */
  problem: HostsProblem | undefined
  /** Likewise. */
  removal: PasswordRemoval | undefined
  /** @param newPassword One to save for it. */
  add: (details: HostDetails, newPassword?: NewPassword) => Change
  /** @param newPassword One to save for it. */
  change: (id: string, details: HostDetails, newPassword?: NewPassword) => Change
  remove: (id: string) => Change
  addFolder: (name: string, parentId?: string) => Change
  renameFolder: (id: string, name: string) => Change
  /** @param parentId The folder to put it in. Without it, it goes to the top. */
  moveFolder: (id: string, parentId?: string) => Change
  /** @param place What the user agreed to delete. */
  removeFolder: (place: FolderPlace) => Change
  /** Shows the list that a change made elsewhere returned. */
  take: (change: Change) => Change
}

/** The engine has another list than the user sees. */
const changedCodes: number[] = [
  errorCodes.unknownHost,
  errorCodes.folderChanged,
  errorCodes.hostChanged
]

const nothing: HostList = { hosts: [], folders: [] }

/** @param engine How the engine is doing, because it keeps the hosts. */
export function useHosts(engine: EngineStatus['state']): HostsState {
  const [list, setList] = useState<HostList>()
  const [problem, setProblem] = useState<HostsProblem>()

  const [removal, setRemoval] = useState<PasswordRemoval>()

  /** Goes up to read them again. */
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (engine !== 'running') return
    window.api.hosts
      .read()
      .then((result) => {
        setList(result.ok ? result.value : nothing)
        if (!result.ok) return setProblem('unavailable')
        const { hosts, isDamaged, passwordsRemovedFrom, arePasswordsStillInFile } = result.value
        setProblem(isDamaged ? 'damaged' : undefined)
        // Another reading of the same list has nothing to remove, and the user still has to see this.
        if (passwordsRemovedFrom.length > 0) {
          setRemoval({
            hosts: hosts.filter(({ id }) => passwordsRemovedFrom.includes(id)),
            isStillInFile: arePasswordsStillInFile
          })
        }
      })
      .catch((error) => {
        console.error('The hosts could not be read:', error)
        setList(nothing)
        setProblem('unavailable')
      })
  }, [engine, round])

  const take = useCallback(async (change: Change): Change => {
    const result = await change
    if (result.ok) {
      setList(result.value)
      setProblem(undefined)
      setRemoval(undefined)
    } else if (changedCodes.includes(result.code)) {
      // Something else changed the list.
      setRound((last) => last + 1)
    }
    return result
  }, [])

  return {
    take,
    list,
    problem,
    removal,
    add: (details, newPassword) => take(window.api.hosts.add(details, newPassword)),
    change: (id, details, newPassword) => take(window.api.hosts.change(id, details, newPassword)),
    remove: (id) => take(window.api.hosts.delete(id)),
    addFolder: (name, parentId) => take(window.api.hosts.addFolder(name, parentId)),
    renameFolder: (id, name) => take(window.api.hosts.renameFolder(id, name)),
    moveFolder: (id, parentId) => take(window.api.hosts.moveFolder(id, parentId)),
    removeFolder: (place) =>
      take(
        window.api.hosts.deleteFolder(place.folder.id, countHosts(place), foldersIn(place).length)
      )
  }
}

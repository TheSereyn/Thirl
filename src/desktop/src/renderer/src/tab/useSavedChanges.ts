import { useEffect, useEffectEvent } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import type { SessionView } from '../session/sessionView'
import type { SessionControl } from '../session/useSession'

/**
 * Brings what changed in the saved host of a session into the session, as far as that needs no new one: its name,
 * the wait after each pasted line, and the saved password for the next sign-in.
 */
export function useSavedChanges(
  { host, status, passwordId: usedPasswordId }: SessionView,
  saved: SavedHost | undefined,
  {
    link,
    setPasteWait,
    setPasswordId
  }: Pick<SessionControl, 'link' | 'setPasteWait' | 'setPasswordId'>
): void {
  const name = saved?.name
  const applyName = useEffectEvent(() => {
    if (host && name !== undefined && name !== host.name) link({ ...host, name })
  })
  useEffect(() => applyName(), [name])

  const passwordId = saved?.passwordId
  const applyPassword = useEffectEvent(() => {
    if (host && passwordId !== usedPasswordId) setPasswordId(passwordId)
  })
  useEffect(() => applyPassword(), [passwordId])

  const wait = saved?.line?.pasteWaitMilliseconds
  const applyWait = useEffectEvent(() => {
    const line = host?.details.line
    if (!line || wait === undefined || wait === line.pasteWaitMilliseconds) return
    setPasteWait(wait)
    link({
      id: host.id,
      name: name ?? host.name,
      details: { ...host.details, line: { ...line, pasteWaitMilliseconds: wait } }
    })
  })
  // The engine cannot change it before the port is open.
  const isReady = status?.state !== 'connecting'
  useEffect(() => {
    if (isReady) applyWait()
  }, [wait, isReady])
}

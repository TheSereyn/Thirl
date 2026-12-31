import { useEffect, useEffectEvent } from 'react'
import type { SavedHost } from '../../../shared/hosts'
import type { SessionView } from '../session/sessionView'
import type { SessionControl } from '../session/useSession'

/**
 * Brings what changed in the saved host of a session into the session, as far as that needs no new one: its name, and
 * the wait after each pasted line.
 */
export function useSavedChanges(
  { host, status }: SessionView,
  saved: SavedHost | undefined,
  { link, setPasteWait }: Pick<SessionControl, 'link' | 'setPasteWait'>
): void {
  const apply = useEffectEvent(() => {
    if (!host || !saved) return
    const { line } = host.details
    const pasteWaitMilliseconds = saved.line?.pasteWaitMilliseconds
    const isOtherWait =
      line !== undefined &&
      pasteWaitMilliseconds !== undefined &&
      pasteWaitMilliseconds !== line.pasteWaitMilliseconds
    if (host.name === saved.name && !isOtherWait) return
    if (!isOtherWait) return link({ ...host, name: saved.name })
    setPasteWait(pasteWaitMilliseconds)
    const details = { ...host.details, line: { ...line, pasteWaitMilliseconds } }
    link({ ...host, name: saved.name, details })
  })
  // The engine cannot change the wait before the port is open.
  const isReady = status?.state !== 'connecting'
  useEffect(() => {
    if (isReady) apply()
  }, [saved, isReady])
}

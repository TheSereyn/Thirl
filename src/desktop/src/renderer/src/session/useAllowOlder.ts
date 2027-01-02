import type { SavedHost } from '../../../shared/hosts'
import type { Change } from '../hosts/useHosts'
import { destinationOf, linkedTo, type SessionView } from './sessionView'
import type { SessionControl } from './useSession'

interface AllowOlderOptions {
  view: SessionView
  /** The host of the session, as it is saved now. */
  saved: SavedHost | undefined
  session: Pick<SessionControl, 'replace'>
  /** Shows the saved hosts after a change. */
  onHosts: (change: Change) => Change
}

/** Allows older algorithms for the host of a session, and connects again. Returns the change to a saved host. */
export function useAllowOlder(options: AllowOlderOptions): () => Change | undefined {
  const { view, saved, session, onHosts } = options

  const change = async ({ id, ...details }: SavedHost): Change => {
    const allowed = { ...details, allowsOlderAlgorithms: true }
    const result = await onHosts(window.api.hosts.change(id, allowed))
    const host = result.ok && result.value.hosts.find((host) => host.id === id)
    // The address of the session can have a username that the user typed for this session.
    if (host) session.replace({ ...linkedTo(host), address: view.address })
    return result
  }

  return () => {
    if (saved) return change(saved)
    session.replace({ ...destinationOf(view), host: view.host, allowsOlderAlgorithms: true })
    return undefined
  }
}

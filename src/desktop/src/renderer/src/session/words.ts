import type { EndReason, SessionStatus } from '../../../shared/session'
import type { SessionView } from './sessionRunner'

/** The words for what the engine and the session report. */

export function describeOpenFailure(failure: SessionView['openFailure']): string | undefined {
  switch (failure) {
    case 'invalidAddress':
      return 'That address can’t be right. Type a user and a host, such as deploy@web-01 or deploy@web-01:2222.'
    case 'unavailable':
      return 'Thirl could not start the session. Try again.'
    case undefined:
      return undefined
  }
}

/** The state of a session in a few words. Undefined when an ending says it all. */
export function describeState(address: string, status: SessionStatus): string | undefined {
  switch (status.state) {
    case 'connecting':
      return `Connecting to ${address}…`
    case 'awaitingHostKey':
      return `Check the key of ${address}`
    case 'hostKeyChanged':
      return `${address} is blocked`
    case 'awaitingPassword':
      return `Signing in to ${address}`
    case 'connected':
      return `Connected to ${address}`
    case 'ended':
      return undefined
  }
}

export function describeEnd(address: string, reason: EndReason): string {
  switch (reason) {
    case 'failed':
      return `Could not connect to ${address}. Check the address and the password, and try again.`
    case 'hostKeyChanged':
      return `${address} stays blocked, because its key is not the one you accepted. Nothing was sent, including your password.`
    case 'trustedHostsUnavailable':
      return `Did not connect to ${address}, because Thirl cannot read or save the hosts you trust. Check the file known_hosts in ~/.config/Thirl, or in %APPDATA%\\Thirl on Windows.`
    case 'closedByHost':
      return `The session with ${address} has ended.`
    case 'closedByUser':
      return `You ended the session with ${address}.`
    case 'connectionLost':
      return `The connection to ${address} was lost.`
  }
}

/** The command that shows the same fingerprint on the host itself. */
export function describeCheck(keyType: string): string {
  const name = keyType.startsWith('ecdsa-') ? 'ecdsa' : keyType.replace(/^ssh-/, '')
  return `ssh-keygen -lf /etc/ssh/ssh_host_${name}_key.pub`
}

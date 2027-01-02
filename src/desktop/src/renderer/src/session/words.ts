import {
  defaultLine,
  type AgentChoice,
  type ControlLine,
  type Destination,
  type EndReason,
  type KeyResult,
  type LineSettings,
  type PasteProgress,
  type SessionKind,
  type SessionStatus
} from '../../../shared/session'
import {
  isNotEncrypted,
  isReconnecting,
  progressOf,
  type Progress,
  type SessionView,
  type LinkedDestination
} from './sessionView'

/** The words for what the engine and the session report. */

export function describeOpenFailure(failure: SessionView['openFailure']): string | undefined {
  switch (failure) {
    case 'invalidHost':
      return 'That is not the name or the address of a host. Type one such as web-01, 192.0.2.7 or 2001:db8::7.'
    case 'invalidPort':
      return 'That port can’t be right. Type a number from 1 to 65535 after the host, such as web-01:2222 or [2001:db8::7]:2222.'
    case 'invalidUsername':
      return 'That username can’t be right. Type only a user before the @, such as deploy@web-01.'
    case 'unexpectedUsername':
      return 'Telnet knows no username before it connects. Type only the host, such as console-01 or console-01:2001.'
    case 'invalidSerialPort':
      return 'That is not the name of a serial port. Type one such as COM3 or /dev/ttyUSB0.'
    case 'unavailable':
      return 'Thirl could not start the session. Try again.'
    case 'missingUsername':
      // Asked for in a prompt.
      return undefined
    case undefined:
      return undefined
  }
}

/** The state of a session in a few words. Undefined when an ending says it all. */
export function describeState(view: SessionView): string | undefined {
  const { address, status } = view
  if (isReconnecting(view)) return `Reconnecting to ${address}…`
  switch (status?.state) {
    case 'connecting':
      return `Connecting to ${address}…`
    case 'awaitingHostKey':
      return `Check the key of ${address}`
    case 'hostKeyChanged':
      return `${address} is blocked`
    case 'awaitingUnlock':
    case 'awaitingSavedPassword':
    case 'awaitingPassphrase':
    case 'awaitingPassword':
    case 'awaitingAnswers':
      return `Signing in to ${address}`
    case 'connected':
      return `Connected to ${address}`
    default:
      return undefined
  }
}

/** Why a session that reconnects dropped. */
export function describeDrop(address: string, reason: EndReason): string {
  return reason === 'closedByHost' ? `${address} closed the connection.` : 'Connection lost.'
}

/** That a session dropped, for a screen reader. */
export function announceDrop(address: string, reason: EndReason): string {
  return reason === 'closedByHost'
    ? `${address} closed the connection. Trying again.`
    : `Lost the connection to ${address}. Trying again.`
}

/** Something that happened to a session in which the user does not work. */
export type News = 'dropped' | 'connectedAgain' | 'ended' | 'needsUser'

/** The same news about several sessions at once. */
export function describeNews(news: News, sessions: number): string {
  switch (news) {
    case 'dropped':
      return `${sessions} sessions lost their connection. Trying again.`
    case 'connectedAgain':
      return `${sessions} sessions are connected again.`
    case 'ended':
      return `${sessions} sessions have ended.`
    case 'needsUser':
      return `${sessions} sessions need you.`
  }
}

/** How many sessions reconnect or need the user. Empty when there are none. */
export function describeAttention(counts: { reconnecting: number; needing: number }): string {
  const { reconnecting, needing } = counts
  return [
    reconnecting > 0 && `${reconnecting} reconnecting`,
    needing > 0 && `${needing} ${needing === 1 ? 'needs' : 'need'} you`
  ]
    .filter(Boolean)
    .join(', ')
}

/** What a session is called. Only what the user typed, because a host may not rename it. */
export function nameOf({ host, address }: LinkedDestination): string {
  return host?.name || address || 'New tab'
}

const progressNames: Record<Progress, string> = {
  notConnected: 'not connected',
  connecting: 'connecting',
  reconnecting: 'reconnecting',
  needsUser: 'needs you',
  connected: 'connected',
  ended: 'ended'
}

/** The state of a session in one or two words. */
export function describeProgress(view: SessionView): string {
  const progress = progressNames[progressOf(view)]
  return isNotEncrypted(view) ? `${progress}, not encrypted` : progress
}

/** For a session that goes on after its host was changed. */
const EARLIER = 'earlier details'

/** The state of a session in the list, and whether it uses details from before its host was changed. */
export function describeRow(view: SessionView, isEarlier: boolean): string {
  return isEarlier ? `${describeProgress(view)}, ${EARLIER}` : describeProgress(view)
}

/** The name and state of a tab in a few words. */
export function describeTab(view: SessionView, isEarlier = false): string {
  return `${nameOf(view)}, ${describeRow(view, isEarlier)}`
}

/** What a kind of session is called. */
export const kindNames: Record<SessionKind, string> = {
  ssh: 'SSH',
  telnet: 'Telnet',
  serial: 'Serial'
}

/** Short for data terminal ready and request to send, which nobody says. */
export const controlLineNames: Record<ControlLine, string> = { dtr: 'DTR', rts: 'RTS' }

export const parityNames: Record<LineSettings['parity'], string> = {
  none: 'None',
  odd: 'Odd',
  even: 'Even'
}

export const flowControlNames: Record<LineSettings['flowControl'], string> = {
  none: 'None',
  rtsCts: 'RTS/CTS',
  xonXoff: 'XON/XOFF'
}

export function countLines(lines: number): string {
  return lines === 1 ? '1 line' : `${lines} lines`
}

/** How a paste ended, from the last that was known of it. */
export function describePasteEnd({ sent, lines }: PasteProgress): string {
  return sent < lines
    ? `The paste stopped after ${sent} of ${countLines(lines)}.`
    : `Pasted ${countLines(lines)}.`
}

/** How a line is used, in the short way that manuals write it, such as 9600 8N1. */
export function describeLine(line: LineSettings): string {
  const { baudRate, dataBits, parity, stopBits, flowControl, dtr, rts, pasteWaitMilliseconds } =
    line
  return [
    `${baudRate} ${dataBits}${parityNames[parity].charAt(0)}${stopBits}`,
    flowControl !== 'none' && flowControlNames[flowControl],
    !dtr && 'DTR off',
    !rts && flowControl !== 'rtsCts' && 'RTS off',
    pasteWaitMilliseconds !== defaultLine.pasteWaitMilliseconds &&
      `${pasteWaitMilliseconds} ms after each pasted line`
  ]
    .filter(Boolean)
    .join(', ')
}

function describeAlgorithms(address: string, older: string[] | undefined): string {
  if (!older) {
    return `${address} offers no algorithm that Thirl allows. Try again, or update the SSH server on the host.`
  }
  if (older.length === 0) {
    return `${address} needs algorithms that Thirl does not have. Update the SSH server on the host.`
  }
  return `${address} offers only older algorithms, which Thirl refuses unless you allow them: ${older.join(', ')}.`
}

const oldHostHint = 'An old host can refuse an RSA key until you allow older algorithms for it.'

/**
 * What came of the key file or the SSH agent of a host, when it did not sign the user in by itself.
 *
 * @param agent Set when the host uses the agent.
 */
export function describeKey(result: KeyResult, agent?: AgentChoice): string {
  switch (result) {
    case 'notWanted':
      return `The host has not asked for ${agent ? 'a key from your SSH agent' : 'your key file'}.`
    case 'refused':
      if (!agent)
        return `The host did not accept your key file. Check that it knows the public half of the key for this user. ${oldHostHint}`
      return agent.key
        ? `The host did not accept the key that you chose from your SSH agent. Check that it knows the public half of the key for this user. ${oldHostHint}`
        : `The host did not accept a key from your SSH agent. Check that it knows one of them for this user. Many hosts allow only a few tries, so if the agent has several keys, edit the host to choose the right one. ${oldHostHint}`
    case 'needsMore':
      return `The host accepted ${agent ? 'a key from your SSH agent' : 'your key file'}, and asks for this as well.`
    case 'fileNotFound':
      return 'Thirl could not find your key file. Edit the host to choose it again.'
    case 'fileNotReadable':
      return 'Thirl could not read your key file. Check that you have permission to read it.'
    case 'fileNotLocal':
      return 'Your key file is on another computer. Copy it to this one, then edit the host to choose it there.'
    case 'fileDamaged':
      return 'Your key file holds no private key that Thirl can read. Choose the private key, and not the public one, whose name often ends in .pub. If it is the right file, it is damaged.'
    case 'fileNotSupported':
      return 'Thirl does not support the type of your key, or the way that its file is encrypted. It takes RSA, ECDSA and Ed25519 keys from OpenSSH and PuTTY.'
    case 'agentNotRunning':
      return `${agentNotRunning} Then connect again.`
    case 'agentEmpty':
      return `${agentEmpty} Then connect again.`
    case 'agentKeyMissing':
      return 'Your SSH agent does not have the key that you chose for this host. Add it to the agent, or edit the host to choose another.'
    case 'agentDeclined':
      return 'Your SSH agent did not sign. If it asks before it uses a key, allow that, then connect again.'
  }
}

/** Thirl learns where the agent is from its environment, and only on Linux. */
export const agentNotRunning =
  'No SSH agent answered. Start yours. On Linux, start Thirl again after that, so that it finds the agent.'

export const agentEmpty =
  'Your SSH agent has no key that Thirl can use. Add one, or unlock the agent if it is locked.'

/** Why the key did not do. Undefined when it is not what stopped the sign-in. */
function describeKeyProblem(
  result: KeyResult | undefined,
  agent: AgentChoice | undefined
): string | undefined {
  return result === 'notWanted' || result === 'needsMore'
    ? undefined
    : result && describeKey(result, agent)
}

export function describeEnd(
  { kind, address, keyFile, agent }: Destination,
  {
    reason,
    signInMethods,
    portGroup,
    olderAlgorithms,
    keyResult
  }: Omit<Extract<SessionStatus, { state: 'ended' }>, 'state'>
): string {
  const keyProblem = describeKeyProblem(keyResult, agent)
  switch (reason) {
    case 'failed':
      if (kind === 'telnet')
        return `Could not connect to ${address}. Check the address and the port.`
      if (kind === 'serial') return `Could not open ${address}. Check that it is a serial port.`
      return `Could not connect to ${address}. The host closed the connection, or did not answer as an SSH server does. Check the port.`
    case 'nameNotFound':
      return `Could not find ${address}. Check the spelling, and whether you need a VPN to look it up.`
    case 'refused':
      return `${address} refused the connection. Check the port, and that ${kind === 'ssh' ? 'the host’s SSH server is running' : 'the host accepts Telnet there'}.`
    case 'noAnswer':
      return `${address} did not answer. Check the address, your network, and whether a firewall is in the way.`
    case 'noSharedAlgorithm':
      return describeAlgorithms(address, olderAlgorithms)
    case 'signInFailed':
      if (keyProblem) return `Could not sign in to ${address}. ${keyProblem}`
      return `${address} did not accept the sign-in, and allows no more attempts. Check the username, and the password or code, then connect again.`
    case 'noSupportedSignIn':
      if (keyProblem) return `Could not sign in to ${address}. ${keyProblem}`
      if (!keyFile && !agent && signInMethods.includes('publickey')) {
        return `${address} asks for an SSH key. Save it as a host, or edit the host that you saved, and choose your key file or SSH agent there.`
      }
      return `Thirl can’t sign in to ${address} yet. The host asks for ${describeMethods(signInMethods)}, which Thirl does not support.`
    case 'hostKeyChanged':
      return `${address} stays blocked, because its key is not the one you accepted. Nothing was sent, including your password.`
    case 'trustedHostsUnavailable':
      return `Did not connect to ${address}, because Thirl cannot read or save the hosts you trust. Check the file known_hosts in ~/.config/Thirl, or in %APPDATA%\\Thirl on Windows.`
    case 'shellEnded':
      return `The shell on ${address} has ended.`
    case 'closedByHost':
      return `${address} closed the connection.`
    case 'closedByUser':
      return `You ended the session with ${address}.`
    case 'connectionLost':
      return `The connection to ${address} was lost. Check your network, then reconnect.`
    case 'gaveUp':
      return `The connection to ${address} was lost, and Thirl could not connect again within 10 minutes. Check your network, then reconnect.`
    case 'portNotFound':
      return `There is no serial port called ${address} on this computer. Check that the adapter is connected.`
    case 'portInUse':
      return `Could not open ${address}. Another program or another session in Thirl may have it open.`
    case 'noPermission':
      return `You have no permission to use ${address}. ${portGroup ? 'See below how to get it.' : 'Ask whoever manages this computer.'}`
    case 'settingsRefused':
      return `${address} does not take these settings. Check the baud rate and the other line settings.`
    case 'deviceRemoved':
      return `${address} is gone. Connect the adapter again, then reconnect.`
    case 'engineStopped':
      return `Part of Thirl, its engine, stopped unexpectedly. The session with ${address} ended with it.`
  }
}

const methodNames: Record<string, string> = {
  publickey: 'another SSH key',
  hostbased: 'proof of the computer you connect from',
  'gssapi-with-mic': 'Kerberos',
  'gssapi-keyex': 'Kerberos'
}

/** Ways to sign in, by their SSH names. One that Thirl does not know keeps its name. */
function describeMethods(methods: string[]): string {
  const names = methods.map((method) =>
    Object.hasOwn(methodNames, method) ? methodNames[method] : `“${method}”`
  )
  return [...new Set(names)].join(' or ')
}

/** The command that shows the same fingerprint on the host itself. */
export function describeCheck(keyType: string): string {
  const name = keyType.startsWith('ecdsa-') ? 'ecdsa' : keyType.replace(/^ssh-/, '')
  return `ssh-keygen -lf /etc/ssh/ssh_host_${name}_key.pub`
}

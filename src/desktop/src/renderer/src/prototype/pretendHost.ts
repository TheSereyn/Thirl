// PROTOTYPE. Hosts that let everybody in, over the fake preload API of the tests.
import { installFakeApi } from '../../../../test/fakeApi'
import { asksForPassword, isSaved } from './vault'

installFakeApi()
const { fake, api } = window
fake.ports = ['/dev/ttyUSB0', '/dev/ttyUSB1', '/dev/ttyACM0']

const { open, write, close } = api.sessions
const hosts = new Map<string, string>()
const prompts = new Map<string, string>()
let hasVaultOpen = false

/** Unlocking signs in every session that waits for a saved password. */
export function setVaultOpen(isOpen: boolean): void {
  hasVaultOpen = isOpen
  if (!isOpen) return
  for (const [id, { address, signIn }] of waiting) if (isSaved(address)) signIn(id)
}
const waiting = new Map<string, { address: string; signIn: (id: string) => void }>()

api.sessions.open = async (destination, size) => {
  const { kind, address } = destination
  if (kind === 'ssh' && !address.includes('@')) return { ok: false, code: 1007 }
  const result = await open(destination, size)
  if (!result.ok) return result
  const id = result.value
  const [user, host] = address.includes('@') ? address.split('@') : ['admin', address]
  hosts.set(id, host)
  const signIn = (): void => {
    waiting.delete(id)
    if (!hosts.has(id)) return
    fake.changeSession(
      {
        state: 'connected',
        canBreak: kind === 'serial',
        protection:
          kind === 'ssh'
            ? {
                kind: 'encrypted',
                keyExchange: { name: 'mlkem768x25519-sha256', isPostQuantum: true }
              }
            : { kind: kind === 'telnet' ? 'notEncrypted' : 'localSerial' }
      },
      id
    )
    const prompt = `\x1b[36m${user}@${host.split(/[.:]/)[0]}\x1b[0m:~$ `
    prompts.set(id, prompt)
    fake.print(`Pretend host ${host}. Nothing here is real.\r\n\r\n${prompt}`, id)
  }
  setTimeout(() => {
    if (!hosts.has(id)) return
    const asks = asksForPassword(address) || (isSaved(address) && !hasVaultOpen)
    if (!asks) return signIn()
    waiting.set(id, { address, signIn })
    fake.changeSession({ state: 'awaitingPassword', again: false }, id)
  }, 500)
  return result
}
api.sessions.answerPassword = async (id) => {
  setTimeout(() => waiting.get(id)?.signIn(id), 500)
  return { ok: true, value: undefined }
}
api.sessions.write = async (id, data) => {
  const text = new TextDecoder().decode(data)
  fake.print(text.replaceAll('\r', `\r\n${prompts.get(id)}`).replaceAll('\x7f', '\b \b'), id)
  return write(id, data)
}
api.sessions.close = async (id) => {
  if (hosts.delete(id)) {
    fake.changeSession({ state: 'ended', reason: 'closedByUser', signInMethods: [] }, id)
    fake.endOutput(id)
  }
  return close(id)
}

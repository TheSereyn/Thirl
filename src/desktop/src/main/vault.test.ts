import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import { KeyAccess } from './keyAccess'
import { VaultCalls } from './vault'

function vaultThatAnswers(answer: () => unknown): { vault: VaultCalls; sent: unknown[][] } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  const keys = new KeyAccess({ chooseFile: async () => undefined, allowAgent: async () => false })
  return { vault: new VaultCalls(() => connection, keys), sent }
}

test('passes on the state of the vault, and refuses one that it does not know', async () => {
  const known = vaultThatAnswers(() => ({ state: 'closed', extra: 1 }))
  expect(await known.vault.read()).toEqual({ ok: true, value: 'closed' })

  const unknown = vaultThatAnswers(() => ({ state: 'ajar' }))
  expect(await unknown.vault.read()).toEqual({ ok: false, code: -1 })
})

test('passes on the names of the saved passwords, and nothing else about them', async () => {
  const password = { id: 'a', name: 'Lab', wasRefused: true }
  const known = vaultThatAnswers(() => ({ passwords: [{ ...password, password: 's3cret' }] }))
  expect(await known.vault.listPasswords()).toEqual({ ok: true, value: [password] })

  const unknown = vaultThatAnswers(() => ({ passwords: [{ id: 'a', name: 'Lab' }] }))
  expect(await unknown.vault.listPasswords()).toEqual({ ok: false, code: -1 })
})

test('sends the master password, and passes on only the code of a refusal', async () => {
  const { vault, sent } = vaultThatAnswers(() => {
    throw new ResponseError(1024, 'wrong')
  })

  expect(await vault.unlock('correct horse')).toEqual({ ok: false, code: 1024 })
  await vault.create('correct horse')
  await vault.changeMasterPassword('correct horse', 'battery staple')

  expect(sent).toEqual([
    ['vault/unlock', { masterPassword: 'correct horse' }],
    ['vault/create', { masterPassword: 'correct horse' }],
    ['vault/changeMasterPassword', { current: 'correct horse', wanted: 'battery staple' }]
  ])
})

test('changes a saved password by its id, and returns the hosts after it was deleted', async () => {
  const { vault, sent } = vaultThatAnswers(() => ({ hosts: [], folders: [] }))

  await vault.renamePassword('a', 'Lab')
  await vault.replacePassword('a', 'new')
  expect(await vault.deletePassword('a', 2)).toEqual({
    ok: true,
    value: { hosts: [], folders: [] }
  })

  expect(sent).toEqual([
    ['vault/renamePassword', { id: 'a', name: 'Lab' }],
    ['vault/replacePassword', { id: 'a', password: 'new' }],
    ['vault/deletePassword', { id: 'a', hosts: 2 }]
  ])
})

test.each<[string, (vault: VaultCalls) => unknown]>([
  ['a name that is not text', (vault) => vault.renamePassword('a', 5)],
  ['a very long name', (vault) => vault.renamePassword('a', 'x'.repeat(601))],
  ['a very long password', (vault) => vault.replacePassword('a', 'x'.repeat(4097))],
  ['a number of hosts that is none', (vault) => vault.deletePassword('a', -1)],
  ['an id that is not text', (vault) => vault.deletePassword({})]
])('refuses %s, and sends nothing', (_, call) => {
  const { vault, sent } = vaultThatAnswers(() => undefined)
  expect(() => call(vault)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

test.each([undefined, 5, 'x'.repeat(1025)])('refuses %s as a master password', (value) => {
  const { vault, sent } = vaultThatAnswers(() => undefined)
  expect(() => vault.unlock(value)).toThrow('Invalid value from the page')
  expect(() => vault.create(value)).toThrow('Invalid value from the page')
  expect(() => vault.changeMasterPassword(value, 'a')).toThrow('Invalid value from the page')
  expect(() => vault.changeMasterPassword('a', value)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import { defaultLine } from '../shared/session'
import { HostCalls } from './hosts'
import { KeyAccess } from './keyAccess'

/**
 * @param chosen The key file that the user chooses when they are asked.
 * @param allowsAgent Whether they let Thirl use the SSH agent, likewise.
 */
function hostsThatAnswer(
  answer: () => unknown,
  chosen?: string,
  allowsAgent = false
): { hosts: HostCalls; sent: unknown[][] } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  const keys = new KeyAccess({
    chooseFile: async () => chosen,
    allowAgent: async () => allowsAgent
  })
  return { hosts: new HostCalls(() => connection, keys), sent }
}

const ssh = { name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }
const serial = { name: '', kind: 'serial', address: 'COM3', notes: 'Rack 4', line: defaultLine }

test('passes on the hosts that the engine has, and nothing that it does not know', async () => {
  const { hosts } = hostsThatAnswer(() => ({
    hosts: [
      { id: 'a', ...ssh, line: null, extra: 1 },
      { id: 'b', ...serial, folderId: 'inner' }
    ],
    folders: [
      { id: 'outer', name: 'Site', parentId: null },
      { id: 'inner', name: 'Rack', parentId: 'outer', extra: 1 }
    ],
    isDamaged: false,
    passwordsRemovedFrom: ['a'],
    arePasswordsStillInFile: false
  }))

  expect(await hosts.read()).toEqual({
    ok: true,
    value: {
      hosts: [
        { id: 'a', ...ssh },
        { id: 'b', ...serial, folderId: 'inner' }
      ],
      folders: [
        { id: 'outer', name: 'Site' },
        { id: 'inner', name: 'Rack', parentId: 'outer' }
      ],
      isDamaged: false,
      passwordsRemovedFrom: ['a'],
      arePasswordsStillInFile: false
    }
  })
})

test.each([
  null,
  {},
  { hosts: [{ id: 'a', ...ssh }], folders: [] },
  { hosts: [], isDamaged: false, passwordsRemovedFrom: [], arePasswordsStillInFile: false },
  { hosts: [], folders: [], isDamaged: false, arePasswordsStillInFile: false },
  {
    hosts: [],
    folders: [],
    isDamaged: false,
    passwordsRemovedFrom: [1],
    arePasswordsStillInFile: false
  },
  { hosts: [], folders: [], isDamaged: false, passwordsRemovedFrom: [] },
  {
    hosts: [],
    folders: [{ id: 'a' }],
    isDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false
  },
  {
    hosts: [ssh],
    folders: [],
    isDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false
  },
  {
    hosts: [{ id: 'a', ...ssh, kind: 'rlogin' }],
    folders: [],
    isDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false
  },
  {
    hosts: [{ id: 'a', ...serial, line: { ...defaultLine, parity: 'mark' } }],
    folders: [],
    isDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false
  }
])('takes no answer like %j', async (answer) => {
  const { hosts } = hostsThatAnswer(() => answer)

  expect(await hosts.read()).toEqual({ ok: false, code: -1 })
})

test('sends the details of a new host, and nothing else', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [{ id: 'a', ...ssh }], folders: [] }))

  expect(await hosts.add({ ...ssh, password: 'secret' })).toEqual({
    ok: true,
    value: { hosts: [{ id: 'a', ...ssh }], folders: [] }
  })
  expect(sent).toEqual([['hosts/add', ssh]])
})

test('passes on that a host may use older algorithms, both ways, and only for SSH', async () => {
  const older = { ...ssh, allowsOlderAlgorithms: true }
  const { hosts, sent } = hostsThatAnswer(() => ({
    hosts: [
      { id: 'a', ...older },
      { id: 'b', ...ssh, allowsOlderAlgorithms: false }
    ],
    folders: []
  }))

  expect(await hosts.add(older)).toEqual({
    ok: true,
    value: {
      hosts: [
        { id: 'a', ...older },
        { id: 'b', ...ssh }
      ],
      folders: []
    }
  })
  await hosts.add({ ...ssh, allowsOlderAlgorithms: false })
  await hosts.add({ ...ssh, kind: 'telnet', allowsOlderAlgorithms: true })
  expect(sent).toEqual([
    ['hosts/add', older],
    ['hosts/add', ssh],
    ['hosts/add', { ...ssh, kind: 'telnet' }]
  ])
  expect(() => hosts.add({ ...ssh, allowsOlderAlgorithms: 'yes' })).toThrow(
    'Invalid value from the page'
  )
})

test('sends which host to change or to delete', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [], folders: [] }))

  expect(await hosts.change('a', { ...serial, id: 'b' })).toEqual({
    ok: true,
    value: { hosts: [], folders: [] }
  })
  expect(await hosts.delete('a')).toEqual({ ok: true, value: { hosts: [], folders: [] } })
  expect(sent).toEqual([
    ['hosts/change', { id: 'a', ...serial }],
    ['hosts/delete', { id: 'a' }]
  ])
})

test('refuses a change or a deletion that names no host, and sends nothing', () => {
  const { hosts, sent } = hostsThatAnswer(() => null)

  for (const id of [undefined, 1, 'a'.repeat(101)]) {
    expect(() => hosts.change(id, ssh)).toThrow('Invalid value from the page')
    expect(() => hosts.delete(id)).toThrow('Invalid value from the page')
  }
  expect(() => hosts.change('a', undefined)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

test('sends which folder to make, rename, move or delete, and where', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [], folders: [] }))

  await hosts.addFolder('Site')
  await hosts.addFolder('Rack', 'a')
  await hosts.renameFolder('a', 'Site B')
  await hosts.moveFolder('a', 'b')
  await hosts.moveFolder('a')
  await hosts.deleteFolder('a', 2, 1)
  await hosts.add({ ...ssh, folderId: 'a' })

  expect(sent).toEqual([
    ['hosts/addFolder', { name: 'Site' }],
    ['hosts/addFolder', { name: 'Rack', parentId: 'a' }],
    ['hosts/renameFolder', { id: 'a', name: 'Site B' }],
    ['hosts/moveFolder', { id: 'a', parentId: 'b' }],
    ['hosts/moveFolder', { id: 'a' }],
    ['hosts/deleteFolder', { id: 'a', hosts: 2, folders: 1 }],
    ['hosts/add', { ...ssh, folderId: 'a' }]
  ])
  for (const name of [undefined, 1, 'a'.repeat(101)]) {
    expect(() => hosts.addFolder(name)).toThrow('Invalid value from the page')
    expect(() => hosts.renameFolder('a', name)).toThrow('Invalid value from the page')
  }
  expect(() => hosts.addFolder('Rack', 1)).toThrow('Invalid value from the page')
  expect(() => hosts.moveFolder(1, 'b')).toThrow('Invalid value from the page')
  expect(() => hosts.moveFolder('a', null)).toThrow('Invalid value from the page')
  expect(() => hosts.deleteFolder(null, 0, 0)).toThrow('Invalid value from the page')
  expect(() => hosts.deleteFolder('a', -1, 0)).toThrow('Invalid value from the page')
  expect(() => hosts.deleteFolder('a', 0, '1')).toThrow('Invalid value from the page')
  expect(() => hosts.add({ ...ssh, folderId: 1 })).toThrow('Invalid value from the page')
  expect(sent).toHaveLength(7)
})

test('gives the page the code when a host is refused', async () => {
  const { hosts } = hostsThatAnswer(() => {
    throw new ResponseError(1004, 'The address is not valid.')
  })

  expect(await hosts.add(ssh)).toEqual({ ok: false, code: 1004 })
})

test.each([
  undefined,
  'switch-1',
  { ...ssh, name: 1 },
  { ...ssh, name: 'a'.repeat(101) },
  { ...ssh, notes: undefined },
  { ...ssh, notes: 'a'.repeat(10_001) },
  { ...ssh, kind: 'rlogin' },
  { ...serial, line: undefined }
])('refuses the host %j, and sends nothing', (details) => {
  const { hosts, sent } = hostsThatAnswer(() => null)

  expect(() => hosts.add(details)).toThrow('Invalid value from the page')
  expect(sent).toEqual([])
})

test('sends a new password beside the details, and the id of a saved one with them', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [], folders: [] }))

  await hosts.add(ssh, { text: 's3cret' })
  await hosts.add(ssh, { text: 's3cret', name: 'Lab', id: 1 })
  await hosts.change('a', { ...ssh, passwordId: 'p1', newPassword: 'not from here' })

  expect(sent).toEqual([
    ['hosts/add', { ...ssh, newPassword: 's3cret' }],
    ['hosts/add', { ...ssh, newPassword: 's3cret', passwordName: 'Lab' }],
    ['hosts/change', { id: 'a', ...ssh, passwordId: 'p1' }]
  ])
  expect(() => hosts.add(ssh, 5)).toThrow()
  expect(() => hosts.add(ssh, 's3cret')).toThrow()
  expect(() => hosts.add(ssh, { text: 'x'.repeat(4097) })).toThrow()
  expect(() => hosts.add(ssh, { text: 's3cret', name: 'x'.repeat(601) })).toThrow()
})

test('takes only a key file that the user chose, or that a saved host has', async () => {
  const mine = { ...ssh, keyFile: '/home/kim/.ssh/id_ed25519' }
  const known = { id: 'a', ...ssh, keyFile: '/home/kim/.ssh/lab' }
  const list = {
    hosts: [known],
    folders: [],
    isDamaged: false,
    passwordsRemovedFrom: [],
    arePasswordsStillInFile: false
  }
  const { hosts, sent } = hostsThatAnswer(() => list, mine.keyFile)
  for (const keyFile of [mine.keyFile, known.keyFile, 5, null]) {
    expect(() => hosts.add({ ...ssh, keyFile })).toThrow('Invalid value from the page')
  }

  expect(await hosts.read()).toMatchObject({ ok: true, value: { hosts: [known] } })
  await hosts.change('a', { ...ssh, keyFile: known.keyFile })
  expect(() => hosts.add(mine)).toThrow('Invalid value from the page')
  expect(await hosts.pickKeyFile()).toBe(mine.keyFile)
  await hosts.add(mine)

  expect(sent.slice(1)).toEqual([
    ['hosts/change', { id: 'a', ...ssh, keyFile: known.keyFile }],
    ['hosts/add', mine]
  ])
})

test('knows no key file after the user chose none', async () => {
  const { hosts } = hostsThatAnswer(() => null)

  expect(await hosts.pickKeyFile()).toBeUndefined()
  expect(() => hosts.add({ ...ssh, keyFile: 'undefined' })).toThrow('Invalid value from the page')
})

const agentKey = {
  fingerprint: 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU',
  type: 'ssh-ed25519',
  comment: 'work'
}

test('asks the agent for its keys only when the user allows that', async () => {
  const answer = { isRunning: true, keys: [{ ...agentKey, extra: 1 }] }
  const refused = hostsThatAnswer(() => answer)
  expect(await refused.hosts.listAgentKeys()).toEqual({ ok: false, code: -2 })
  expect(refused.sent).toEqual([])

  const { hosts, sent } = hostsThatAnswer(() => answer, undefined, true)
  expect(await hosts.listAgentKeys()).toEqual({
    ok: true,
    value: { isRunning: true, keys: [agentKey] }
  })
  expect(sent).toEqual([['agent/listKeys']])
})

test('a host can use the agent only when the user allows that', async () => {
  const agent = { key: agentKey.fingerprint }
  const list = { hosts: [{ id: 'a', ...ssh, agent: { key: null } }], folders: [] }
  const refused = hostsThatAnswer(() => list)
  expect(await refused.hosts.add({ ...ssh, agent })).toEqual({ ok: false, code: -2 })
  expect(refused.sent).toEqual([])

  const { hosts, sent } = hostsThatAnswer(() => list, undefined, true)
  expect(await hosts.add({ ...ssh, agent })).toEqual({
    ok: true,
    value: { hosts: [{ id: 'a', ...ssh, agent: {} }], folders: [] }
  })
  expect(sent).toEqual([['hosts/add', { ...ssh, agent }]])
})

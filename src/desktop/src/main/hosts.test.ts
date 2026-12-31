import { ResponseError, type MessageConnection } from 'vscode-jsonrpc/node'
import { expect, test } from 'vitest'
import { defaultLine } from '../shared/session'
import { HostCalls } from './hosts'

function hostsThatAnswer(answer: () => unknown): { hosts: HostCalls; sent: unknown[][] } {
  const sent: unknown[][] = []
  const sendRequest = async (...request: unknown[]): Promise<unknown> => {
    sent.push(request)
    return answer()
  }
  const connection = { sendRequest } as unknown as MessageConnection
  return { hosts: new HostCalls(() => connection), sent }
}

const ssh = { name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }
const serial = { name: '', kind: 'serial', address: 'COM3', notes: 'Rack 4', line: defaultLine }

test('passes on the hosts that the engine has, and nothing that it does not know', async () => {
  const { hosts } = hostsThatAnswer(() => ({
    hosts: [
      { id: 'a', ...ssh, line: null, extra: 1 },
      { id: 'b', ...serial }
    ],
    isDamaged: false
  }))

  expect(await hosts.read()).toEqual({
    ok: true,
    value: {
      hosts: [
        { id: 'a', ...ssh },
        { id: 'b', ...serial }
      ],
      isDamaged: false
    }
  })
})

test.each([
  null,
  {},
  { hosts: [{ id: 'a', ...ssh }] },
  { hosts: [ssh], isDamaged: false },
  { hosts: [{ id: 'a', ...ssh, kind: 'rlogin' }], isDamaged: false },
  { hosts: [{ id: 'a', ...serial, line: { ...defaultLine, parity: 'mark' } }], isDamaged: false }
])('takes no answer like %j', async (answer) => {
  const { hosts } = hostsThatAnswer(() => answer)

  expect(await hosts.read()).toEqual({ ok: false, code: -1 })
})

test('sends the details of a new host, and nothing else', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [{ id: 'a', ...ssh }] }))

  expect(await hosts.add({ ...ssh, password: 'secret' })).toEqual({
    ok: true,
    value: [{ id: 'a', ...ssh }]
  })
  expect(sent).toEqual([['hosts/add', ssh]])
})

test('sends which host to change or to delete', async () => {
  const { hosts, sent } = hostsThatAnswer(() => ({ hosts: [] }))

  expect(await hosts.change('a', { ...serial, id: 'b' })).toEqual({ ok: true, value: [] })
  expect(await hosts.delete('a')).toEqual({ ok: true, value: [] })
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

import { expect, test } from 'vitest'
import { KeyAccess } from './keyAccess'

const fingerprint = 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU'

test('asks the user in one window at a time', async () => {
  const answers: ((path: string) => void)[] = []
  const keys = new KeyAccess({
    chooseFile: () => new Promise((resolve) => answers.push(resolve)),
    allowAgent: async () => false
  })

  const both = [keys.pickFile(), keys.pickFile()]
  expect(answers).toHaveLength(1)
  answers[0]('/home/kim/.ssh/lab')
  expect(await Promise.all(both)).toEqual(['/home/kim/.ssh/lab', '/home/kim/.ssh/lab'])

  void keys.pickFile()
  expect(answers).toHaveLength(2)
})

test('can ask again when the window could not open', async () => {
  let isBroken = true
  const keys = new KeyAccess({
    chooseFile: async () => {
      if (isBroken) throw new Error('No window')
      return '/home/kim/.ssh/lab'
    },
    allowAgent: async () => false
  })

  await expect(keys.pickFile()).rejects.toThrow('No window')
  isBroken = false
  expect(await keys.pickFile()).toBe('/home/kim/.ssh/lab')
})

/** @param answers What the user says each time that they are asked. */
function accessWith(...answers: boolean[]): { keys: KeyAccess; asked: () => number } {
  let asked = 0
  const allowAgent = async (): Promise<boolean> => answers[asked++]
  return {
    keys: new KeyAccess({ chooseFile: async () => undefined, allowAgent }),
    asked: () => asked
  }
}

test('the page can use the agent once the user has allowed it, and they are not asked again', async () => {
  const { keys, asked } = accessWith(false, true)

  expect(() => keys.checkAgent({})).toThrow('Invalid value from the page')
  expect(await keys.mayUseAgent()).toBe(false)
  expect(() => keys.checkAgent({})).toThrow('Invalid value from the page')
  expect(await keys.mayUseAgent()).toBe(true)
  expect(await keys.mayUseAgent()).toBe(true)
  expect(asked()).toBe(2)
  expect(keys.checkAgent({ extra: 1 })).toEqual({})
  expect(keys.checkAgent({ key: fingerprint })).toEqual({ key: fingerprint })
})

test('a saved host that uses the agent shows that the user allowed it', async () => {
  const { keys, asked } = accessWith()
  const host = { id: 'a', name: '', notes: '', kind: 'ssh' as const, address: 'admin@switch-1' }

  keys.learn({ hosts: [host], folders: [] })
  expect(() => keys.checkAgent({})).toThrow('Invalid value from the page')
  keys.learn({ hosts: [{ ...host, agent: {} }], folders: [] })

  expect(await keys.mayUseAgent()).toBe(true)
  expect(asked()).toBe(0)
})

test.each([
  null,
  'any',
  { key: 5 },
  { key: null },
  { key: '' },
  { key: 'MD5:00' },
  { key: `${fingerprint}=` }
])('takes no agent such as %j', async (value) => {
  const { keys } = accessWith(true)
  await keys.mayUseAgent()
  expect(() => keys.checkAgent(value)).toThrow('Invalid value from the page')
})

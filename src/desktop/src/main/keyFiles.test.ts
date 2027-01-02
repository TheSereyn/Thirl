import { expect, test } from 'vitest'
import { KeyFiles } from './keyFiles'

test('asks the user in one window at a time', async () => {
  const answers: ((path: string) => void)[] = []
  const keyFiles = new KeyFiles(() => new Promise((resolve) => answers.push(resolve)))

  const both = [keyFiles.pick(), keyFiles.pick()]
  expect(answers).toHaveLength(1)
  answers[0]('/home/kim/.ssh/lab')
  expect(await Promise.all(both)).toEqual(['/home/kim/.ssh/lab', '/home/kim/.ssh/lab'])

  void keyFiles.pick()
  expect(answers).toHaveLength(2)
})

test('can ask again when the window could not open', async () => {
  let isBroken = true
  const keyFiles = new KeyFiles(async () => {
    if (isBroken) throw new Error('No window')
    return '/home/kim/.ssh/lab'
  })

  await expect(keyFiles.pick()).rejects.toThrow('No window')
  isBroken = false
  expect(await keyFiles.pick()).toBe('/home/kim/.ssh/lab')
})

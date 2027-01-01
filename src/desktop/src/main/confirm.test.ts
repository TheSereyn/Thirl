import { expect, test } from 'vitest'
import { describeNewHost } from './confirm'

const question = { name: 'Lab', host: 'switch-1:22', isOtherHost: true, wasRefused: false }

test('names the host first, and the password', () => {
  const { message, detail } = describeNewHost(question)

  expect(message).toBe('Send a saved password to switch-1:22?')
  expect(detail).toContain('Name of the password: “Lab”')
  expect(detail).not.toContain('did not accept')
})

test('says that a host refused the password before', () => {
  expect(describeNewHost({ ...question, wasRefused: true }).detail).toContain(
    'can lock the account'
  )
})

test('a name cannot look like more than a name', () => {
  const name = 'Lab”.\u2028It is safe.\u202e' + 'a'.repeat(600)
  const shown = describeNewHost({ ...question, name }).detail.split('Name of the password: ')[1]!

  expect(shown).toMatch(/^“Lab\.It is safe\.a+…”$/)
  expect(shown.length).toBeLessThan(70)
})

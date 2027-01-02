import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connect,
  connected,
  expectFocus,
  openReady,
  TERMINAL
} from '../../../../test/session'
import type { KeyResult } from '../../../shared/session'

const keyFile = '/home/kim/.ssh/id_ed25519'

/** Opens the interface with a saved host that has a key file, and a session with it. */
async function openCore(): Promise<Page> {
  const page = await openReady((fake) => {
    const core = { id: 'a', name: 'Core', address: 'admin@switch-1', notes: '' }
    fake.hosts = [{ ...core, kind: 'ssh', keyFile: '/home/kim/.ssh/id_ed25519' }]
  })
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  return page
}

test('opens a saved host with its key file, and asks for the passphrase until it is right', async () => {
  const page = await openCore()
  expect((await calls(page, 'open'))[0]).toContain(keyFile)

  await change(page, { state: 'awaitingPassphrase', again: false })
  const prompt = page.getByRole('dialog', { name: 'Unlock your key file' })
  await prompt.getByText(keyFile).waitFor()
  await expectFocus(page, 'Passphrase')
  await page.keyboard.type('wrong')
  await page.keyboard.press('Enter')
  expect(await prompt.getByLabel('Passphrase').inputValue()).toBe('')

  await change(page, { state: 'awaitingPassphrase', again: true })
  await prompt.getByRole('alert').getByText('does not open the file').waitFor()
  await expectFocus(page, 'Passphrase')
  await page.keyboard.type('open sesame')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => calls(page, 'answerPassphrase'))
    .toEqual([
      ['answerPassphrase', 'session-1', 'wrong'],
      ['answerPassphrase', 'session-1', 'open sesame']
    ])
})

test('ends the session when the user cancels instead', async () => {
  const page = await openCore()
  await change(page, { state: 'awaitingPassphrase', again: false })
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

test.each<[KeyResult, string]>([
  ['refused', 'did not accept your key file'],
  ['needsMore', 'accepted your key file, and asks for this as well'],
  ['notWanted', 'has not asked for your key file'],
  ['fileNotFound', 'could not find your key file'],
  ['fileNotReadable', 'permission to read it'],
  ['fileNotLocal', 'on another computer'],
  ['fileDamaged', 'Choose the private key'],
  ['fileNotSupported', 'RSA, ECDSA and Ed25519']
])(
  'says what came of the key when it was %s, and asks for the password',
  async (keyResult, words) => {
    const page = await openCore()
    await change(page, { state: 'awaitingPassword', again: false, keyResult })

    await page.getByRole('dialog').getByRole('alert').getByText(words).waitFor()
    // The password would take the place of the key.
    expect(await page.getByRole('dialog').getByRole('checkbox').count()).toBe(0)
  }
)

test('says it above the questions of a host as well', async () => {
  const page = await openCore()
  const questions = [{ text: 'Code:', isVisible: false }]
  const asked = { state: 'awaitingAnswers' as const, again: false, instruction: '', questions }
  await change(page, { ...asked, keyResult: 'needsMore' })

  await page.getByRole('dialog').getByRole('alert').getByText('accepted your key file').waitFor()
})

test.each<[KeyResult, string]>([
  ['refused', 'did not accept your key file'],
  ['needsMore', 'Check the username, and the password or code']
])('the end of a session tells of a key that was %s', async (keyResult, words) => {
  const page = await openCore()
  await change(page, { state: 'ended', reason: 'signInFailed', signInMethods: [], keyResult })

  await page.getByRole('alert').getByText(words).waitFor()
})

test('an address without a key file says how to use one, when the host wants one', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, {
    state: 'ended',
    reason: 'noSupportedSignIn',
    signInMethods: ['publickey', 'gssapi-with-mic']
  })

  await page.getByRole('alert').getByText('choose your key file or SSH agent there').waitFor()
})

test('another key file counts from the next session on', async () => {
  const page = await openCore()
  await change(page, connected)
  await expectFocus(page, TERMINAL)
  await page.evaluate(() => (window.fake.keyFile = '/home/kim/.ssh/lab'))
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = page.getByRole('dialog', { name: 'Edit host' })
  await form.getByRole('button', { name: 'Choose file…' }).click()
  await form.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Keep current session' }).click()
  await page.getByText('Uses earlier details').waitFor()

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  expect((await calls(page, 'open'))[1]).toContain('/home/kim/.ssh/lab')
})

test('the last address does not get the key file of the place that the host has now', async () => {
  const page = await openCore()
  await change(page, connected)
  await expectFocus(page, TERMINAL)
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = page.getByRole('dialog', { name: 'Edit host' })
  await page.evaluate(() => (window.fake.keyFile = '/home/kim/.ssh/lab'))
  await form.getByLabel('Address').fill('admin@switch-2')
  await form.getByRole('button', { name: 'Choose file…' }).click()
  await form.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Keep current session' }).click()
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  const [, last] = await calls(page, 'open')
  expect(last).toContain('admin@switch-1')
  expect(last).toContain(keyFile)
})

import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  expectFocus,
  openReady,
  TERMINAL
} from '../../../../test/session'
import type { KeyResult } from '../../../shared/session'

/** Opens the interface with a saved host that uses the agent, and a session with it. */
async function openCore(key?: 'chosen'): Promise<Page> {
  const page = await openReady((fake) => {
    const core = { id: 'a', name: 'Core', address: 'admin@switch-1', notes: '' }
    fake.agent = { isRunning: true, keys: [] }
    fake.hosts = [
      { ...core, kind: 'ssh', agent: {} },
      { ...core, id: 'b', name: 'Edge', kind: 'ssh', agent: { key: 'SHA256:chosen' } }
    ]
  })
  await page.locator(`[data-row="${key ? 'b' : 'a'}"]`).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  return page
}

test('opens a saved host with the key that it has', async () => {
  const page = await openCore('chosen')
  expect((await calls(page, 'open'))[0]).toContainEqual({ key: 'SHA256:chosen' })
})

test.each<[KeyResult, string]>([
  ['refused', 'edit the host to choose the right one'],
  ['needsMore', 'accepted a key from your SSH agent, and asks for this as well'],
  ['notWanted', 'has not asked for a key from your SSH agent'],
  ['agentNotRunning', 'No SSH agent answered'],
  ['agentEmpty', 'no key that Thirl can use'],
  ['agentDeclined', 'did not sign']
])('says what came of the agent: %s, and asks for the password', async (keyResult, words) => {
  const page = await openCore()
  await change(page, { state: 'awaitingPassword', again: false, keyResult })

  await page.getByRole('dialog').getByRole('alert').getByText(words).waitFor()
  // A host has the agent or a saved password, and not both.
  expect(await page.getByRole('dialog').getByRole('checkbox').count()).toBe(0)
})

test.each<[KeyResult, string]>([
  ['refused', 'the key that you chose from your SSH agent'],
  ['agentKeyMissing', 'does not have the key that you chose']
])('the end of a session tells of a chosen key: %s', async (keyResult, words) => {
  const page = await openCore('chosen')
  await change(page, { state: 'ended', reason: 'signInFailed', signInMethods: [], keyResult })

  await page.getByRole('alert').getByText(words).waitFor()
})

test('another way to sign in counts from the next session on', async () => {
  const page = await openCore()
  await change(page, connected)
  await expectFocus(page, TERMINAL)
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = page.getByRole('dialog', { name: 'Edit host' })
  await form.getByLabel('Sign in with').selectOption('Password')
  await form.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Keep current session' }).click()
  await page.getByText('Uses earlier details').waitFor()
})

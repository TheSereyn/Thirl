import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, openReady } from '../../../../test/session'
import type { Fake } from '../../../../test/fakeApi'

const work = 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU'
const gone = 'SHA256:n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg'

/** Runs in the page. */
function withKeys(fake: Fake): void {
  fake.agent = {
    isRunning: true,
    keys: [
      {
        fingerprint: 'SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU',
        type: 'ssh-ed25519',
        comment: 'kim@work'
      },
      {
        fingerprint: 'SHA256:LCa0a2j/xo/5m0U8HTBBNBNCLXBkg7+g+YpeiGJm564',
        type: 'ssh-rsa',
        comment: ''
      }
    ]
  }
}

async function addHost(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByLabel('Sign in with').selectOption('SSH agent')
  return form
}

function keyOf(form: Locator): Locator {
  return form.getByRole('combobox', { name: 'Key', exact: true })
}

async function saved(page: Page, call: string): Promise<unknown> {
  await expect.poll(async () => (await calls(page, call)).length).toBe(1)
  return (await calls(page, call))[0].at(-1)
}

test('a host signs in with any key in the agent, unless the user chooses one', async () => {
  const page = await openReady(withKeys)
  const form = await addHost(page)
  await form.getByText('2 keys found.').waitFor()
  expect(await keyOf(form).locator('option').allInnerTexts()).toEqual([
    'Any key in the agent',
    'kim@work, ed25519, SHA256:47DEQpj8…',
    'No name, rsa, SHA256:LCa0a2j/…'
  ])
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'addHost')).toEqual({
    name: '',
    kind: 'ssh',
    address: 'admin@switch-1',
    notes: '',
    agent: {}
  })
})

test('saves the key that the user chose, and shows all of its fingerprint', async () => {
  const page = await openReady(withKeys)
  const form = await addHost(page)
  await form.getByText('2 keys found.').waitFor()
  await keyOf(form).selectOption(work)
  await form.getByText(work, { exact: true }).waitFor()
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'addHost')).toMatchObject({ agent: { key: work } })
})

test('says so when the user does not allow the agent, and asks again on Refresh', async () => {
  const page = await openReady()
  const form = await addHost(page)
  await form.getByText('You did not allow Thirl to use your SSH agent').waitFor()

  await page.evaluate(() => (window.fake.agent = { isRunning: false, keys: [] }))
  await form.getByRole('button', { name: 'Refresh the keys' }).click()
  await form.getByText('No SSH agent answered').waitFor()

  await page.evaluate(() => (window.fake.agent = { isRunning: true, keys: [] }))
  await form.getByRole('button', { name: 'Refresh the keys' }).click()
  await form.getByText('has no key that Thirl can use').waitFor()
})

test('only asks for the keys when the user wants the agent', async () => {
  const page = await openReady(withKeys)
  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Sign in with').selectOption('Key file')
  expect(await calls(page, 'listAgentKeys')).toEqual([])
})

test('keeps a chosen key that the agent does not have now', async () => {
  const page = await openReady((fake) => {
    fake.agent = { isRunning: true, keys: [] }
    fake.hosts = [
      {
        id: 'a',
        name: 'Core',
        kind: 'ssh',
        address: 'admin@switch-1',
        notes: '',
        agent: { key: 'SHA256:n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg' }
      }
    ]
  })
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const form = page.getByRole('dialog', { name: 'Edit host' })
  await expect
    .poll(() => keyOf(form).locator('option:checked').innerText())
    .toBe('Not in the agent now')
  await form.getByLabel('Notes').fill('Rack 4')
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'changeHost')).toMatchObject({ notes: 'Rack 4', agent: { key: gone } })
})

test('waits for the engine before it asks', async () => {
  const page = await openReady(withKeys)
  await page.evaluate(() => window.fake.changeStatus({ state: 'starting' }))
  const form = await addHost(page)
  await form.getByText('once its engine runs').waitFor()
  expect(await calls(page, 'listAgentKeys')).toEqual([])

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '1.0' }))
  await form.getByText('2 keys found.').waitFor()
})

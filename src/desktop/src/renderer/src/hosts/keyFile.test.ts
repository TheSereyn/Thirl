import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, openReady } from '../../../../test/session'

const core = { id: 'a', name: 'Core', kind: 'ssh' as const, address: 'admin@switch-1', notes: '' }
const keyFile = '/home/kim/.ssh/id_ed25519'

async function addHost(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill(core.address)
  await form.getByLabel('Sign in with').selectOption('Key file')
  return form
}

/** The list to choose how to sign in has the same words in it. */
function field(form: Locator): Locator {
  return form.getByRole('textbox', { name: 'Key file' })
}

async function edit(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  return page.getByRole('dialog', { name: 'Edit host' })
}

async function saved(page: Page, call: string): Promise<unknown> {
  await expect.poll(async () => (await calls(page, call)).length).toBe(1)
  return (await calls(page, call))[0].at(-1)
}

test('saves the place of a key file that the user chose, and no password', async () => {
  const page = await openReady((fake) => (fake.keyFile = '/home/kim/.ssh/id_ed25519'))
  const form = await addHost(page)
  expect(await form.getByLabel('Password', { exact: true }).count()).toBe(0)
  await form.getByRole('button', { name: 'Choose file…' }).click()
  await expect.poll(() => field(form).inputValue()).toBe(keyFile)
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'addHost')).toEqual({
    name: '',
    kind: 'ssh',
    address: core.address,
    notes: '',
    keyFile
  })
})

test('does not save without a key file, and says so', async () => {
  const page = await openReady()
  const form = await addHost(page)
  await form.getByRole('button', { name: 'Save' }).click()

  await form.getByRole('alert').getByText('Choose a key file first').waitFor()
  const path = field(form)
  await expect.poll(() => path.evaluate((path) => path === document.activeElement)).toBe(true)
  // The user closes the window without choosing one.
  await form.getByRole('button', { name: 'Choose file…' }).click()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => path.evaluate((path) => path === document.activeElement)).toBe(true)
  expect(await calls(page, 'addHost')).toEqual([])
})

test('says so when the window to choose a file does not open', async () => {
  const page = await openReady((fake) => (fake.keyFile = null))
  const form = await addHost(page)
  await form.getByRole('button', { name: 'Choose file…' }).click()

  await form.getByRole('alert').getByText('could not open the window').waitFor()
  await page.evaluate(() => (window.fake.keyFile = '/home/kim/.ssh/id_ed25519'))
  await form.getByRole('button', { name: 'Choose file…' }).click()
  await expect.poll(() => field(form).inputValue()).toBe(keyFile)
  expect(await form.getByRole('alert').count()).toBe(0)
})

test('keeps the key file of a host that is changed', async () => {
  const page = await openReady((fake) => {
    fake.hosts = [
      {
        id: 'a',
        name: 'Core',
        kind: 'ssh',
        address: 'admin@switch-1',
        notes: '',
        keyFile: '/home/kim/.ssh/id_ed25519'
      }
    ]
  })
  const form = await edit(page)
  expect(await field(form).inputValue()).toBe(keyFile)
  await form.getByLabel('Notes').fill('Rack 4')
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'changeHost')).toMatchObject({ notes: 'Rack 4', keyFile })
})

test('a host goes back to a password, and forgets the key file', async () => {
  const page = await openReady((fake) => {
    fake.hosts = [
      { id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '', keyFile: '/k' }
    ]
  })
  const form = await edit(page)
  await form.getByLabel('Sign in with').selectOption('Password')
  await form.getByRole('button', { name: 'Save' }).click()

  expect(await saved(page, 'changeHost')).not.toHaveProperty('keyFile')
})

test('takes no file on another computer', async () => {
  const page = await openReady((fake) => (fake.keyFile = '\\\\files-1\\keys\\lab.ppk'))
  const form = await addHost(page)
  await form.getByRole('button', { name: 'Choose file…' }).click()

  await form.getByRole('alert').getByText('on another computer').waitFor()
  expect(await field(form).inputValue()).toBe('')
})

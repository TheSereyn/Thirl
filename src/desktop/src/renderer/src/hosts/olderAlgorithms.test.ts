import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, change, connected, openConnected, openReady } from '../../../../test/session'

const setting = 'Allow older algorithms'

/** Opens the interface with a saved host that has the setting. */
function openCore(): Promise<Page> {
  return openReady((fake) => {
    fake.hosts = [
      {
        id: 'a',
        name: 'Core',
        kind: 'ssh',
        address: 'admin@switch-1',
        notes: '',
        allowsOlderAlgorithms: true
      }
    ]
  })
}

async function edit(page: Page): Promise<ReturnType<Page['locator']>> {
  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  return page.getByRole('dialog', { name: 'Edit host' })
}

test('older algorithms are off at first, and turning them on warns of what is less safe', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  expect(await form.getByLabel(setting).isChecked()).toBe(false)
  const warning = form.getByText('less safe')
  expect(await warning.count()).toBe(0)

  await form.getByLabel(setting).check()
  await warning.waitFor()
  await form.getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await calls(page, 'addHost')).length).toBe(1)
  expect(await calls(page, 'addHost')).toEqual([
    [
      'addHost',
      { name: '', kind: 'ssh', address: 'admin@switch-1', notes: '', allowsOlderAlgorithms: true }
    ]
  ])
})

test('only an SSH host has the setting', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel(setting).check()
  await form.getByLabel('Kind of session').selectOption('Telnet')
  expect(await form.getByLabel(setting).count()).toBe(0)
  await form.getByLabel('Address').fill('switch-1')
  await form.getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await calls(page, 'addHost')).length).toBe(1)
  expect(await calls(page, 'addHost')).toEqual([
    ['addHost', { name: '', kind: 'telnet', address: 'switch-1', notes: '' }]
  ])
})

test('a session with the host uses the setting, and turning it off asks about a restart', async () => {
  const page = await openCore()
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  expect((await calls(page, 'open'))[0]).toContain('older')
  await change(page, connected)

  const form = await edit(page)
  expect(await form.getByLabel(setting).isChecked()).toBe(true)
  await form.getByLabel(setting).uncheck()
  await form.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Restart session' }).click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  expect((await calls(page, 'open'))[1]).not.toContain('older')
  expect((await calls(page, 'changeHost'))[0][2]).not.toHaveProperty('allowsOlderAlgorithms')
})

test('typing the address of the saved host again keeps its setting, and another address does not', async () => {
  const page = await openCore()
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, { state: 'ended', reason: 'refused', signInMethods: [] })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await change(page, { state: 'ended', reason: 'refused', signInMethods: [] })
  await page.getByLabel('Address').fill('admin@switch-2')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(3)

  const opened = (await calls(page, 'open')).map((call) => call.includes('older'))
  expect(opened).toEqual([true, true, false])
})

test('a tab whose session ended connects with the setting as it is now', async () => {
  const page = await openCore()
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, { state: 'ended', reason: 'refused', signInMethods: [] })
  const form = await edit(page)
  await form.getByLabel(setting).uncheck()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => form.count()).toBe(0)

  await page.getByRole('button', { name: 'Connect', exact: true }).click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  expect((await calls(page, 'open'))[1]).not.toContain('older')
})

test('a session without the setting is saved without it', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Save host' }).click()
  const form = page.getByRole('dialog', { name: 'Save host' })

  expect(await form.getByLabel(setting).isChecked()).toBe(false)
})

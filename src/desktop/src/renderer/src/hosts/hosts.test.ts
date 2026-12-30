import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  expectFocus,
  openConnected,
  openReady,
  tabs
} from '../../../../test/session'
import { defaultLine } from '../../../shared/session'

function panel(page: Page): ReturnType<Page['locator']> {
  return page.getByRole('navigation', { name: 'Hosts' })
}

/** What the list shows, a line for each host. */
async function listed(page: Page): Promise<string[]> {
  const texts = await panel(page).getByRole('listitem').allInnerTexts()
  return texts.map((text) => text.replace(/\n+/g, ' | '))
}

test('a host that the user adds is saved, listed, and opened with one click', async () => {
  const page = await openReady()
  await panel(page).getByText('No saved hosts yet').waitFor()

  await panel(page).getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await expectFocus(page, 'Address')
  await page.keyboard.type('admin@switch-1.example.com')
  await form.getByLabel('Name').fill('Core switch')
  await form.getByLabel('Notes').fill('Rack 4')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect.poll(() => listed(page)).toEqual(['Core switch | SSH · admin@switch-1.example.com'])
  expect(await form.count()).toBe(0)
  expect(await calls(page, 'addHost')).toEqual([
    [
      'addHost',
      { name: 'Core switch', kind: 'ssh', address: 'admin@switch-1.example.com', notes: 'Rack 4' }
    ]
  ])

  await panel(page).getByRole('button', { name: 'Core switch' }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  const [[, address, , kind]] = await calls(page, 'open')
  expect([address, kind]).toEqual(['admin@switch-1.example.com', 'ssh'])
  // In the tab that had no session yet.
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['admin@switch-1.example.com, connected'])
})

test('a serial host keeps its port and line settings', async () => {
  const page = await openReady((fake) => (fake.ports = ['COM3', 'COM4']))
  await panel(page).getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Kind of session').selectOption('Serial')
  await form.getByRole('combobox', { name: 'Port' }).selectOption('COM4')
  await form.getByText('Line settings').click()
  await form.getByLabel('Baud rate').selectOption('115200')
  await form.getByRole('button', { name: 'Save' }).click()
  await panel(page).getByRole('button', { name: 'COM4' }).click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  const [[, address, , kind, line]] = await calls(page, 'open')
  expect([address, kind, line]).toEqual(['COM4', 'serial', { ...defaultLine, baudRate: 115200 }])
})

test('a click opens a new tab when the current one has a session', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Add host' }).click()
  await page.getByRole('dialog').getByLabel('Kind of session').selectOption('Telnet')
  await page.getByLabel('Address').fill('console-1.example.com')
  await page.keyboard.press('Enter')

  await panel(page).getByRole('button', { name: 'console-1' }).dblclick()

  await expect.poll(() => tabs(page)).toHaveLength(2)
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  expect((await calls(page, 'close')).length).toBe(0)
})

test('an address that cannot be right stays in the form, with the reason', async () => {
  const page = await openReady()
  await page.evaluate(() => (window.fake.hostRefusal = 1005))
  await page.getByRole('button', { name: 'Add host' }).click()
  await page.keyboard.type('switch-1:99999')
  await page.keyboard.press('Enter')

  await page.getByRole('alert').getByText('That port can’t be right').waitFor()
  expect(await page.getByRole('dialog').getByLabel('Address').inputValue()).toBe('switch-1:99999')

  await page.evaluate(() => (window.fake.hostRefusal = 1011))
  await page.keyboard.press('Enter')
  await page.getByRole('alert').getByText('could not save the host').waitFor()
})

test('a damaged list says so, until the next host is saved', async () => {
  const page = await openReady((fake) => (fake.areHostsDamaged = true))
  await panel(page).getByRole('alert').getByText('saved hosts are damaged').waitFor()

  await page.getByRole('button', { name: 'Add host' }).click()
  await page.keyboard.type('switch-1')
  await page.keyboard.press('Enter')

  await expect.poll(() => listed(page)).toEqual(['switch-1 | SSH'])
  expect(await page.getByRole('alert').count()).toBe(0)
})

test('hosts that cannot be opened are not called damaged', async () => {
  const page = await openReady((fake) => (fake.hostRefusal = 1011))

  await panel(page).getByRole('alert').getByText('could not open your saved hosts').waitFor()
})

test('a pane whose session did not open is used for the next host', async () => {
  const page = await openReady((fake) => {
    fake.hosts = ['switch-1', 'switch-2'].map((address) => ({
      ...{ id: address, name: '', kind: 'ssh', address, notes: '' }
    }))
    fake.refusal = 1007
  })
  await panel(page).getByRole('button', { name: 'switch-1' }).click()
  await page.getByRole('dialog', { name: 'Who signs in?' }).getByText('switch-1').first().waitFor()

  await panel(page).getByRole('button', { name: 'switch-2' }).click()

  await expect.poll(() => tabs(page)).toEqual(['switch-2, needs you'])
})

test('Ctrl+Shift+L hides the hosts and goes back to the session, and then shows them and goes there', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+L')
  await expect.poll(() => panel(page).count()).toBe(0)
  await page.keyboard.type('ls')
  await expect
    .poll(async () => (await calls(page, 'write')).map((call) => call[2]).join(''))
    .toBe('ls')

  await page.keyboard.press('Control+Shift+L')
  await panel(page).waitFor()
  const focused = page.locator(':focus')
  await expect.poll(() => focused.innerText()).toBe('Add host')
  await page.keyboard.press('Control+Shift+L')
  await page.keyboard.type('!')
  await expect
    .poll(async () => (await calls(page, 'write')).map((call) => call[2]).join(''))
    .toBe('ls!')
})

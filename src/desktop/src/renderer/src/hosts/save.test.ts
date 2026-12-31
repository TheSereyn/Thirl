import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  expectFocus,
  openConnected,
  openReady,
  tabs,
  TERMINAL
} from '../../../../test/session'

test('a session with a typed address is saved as a host, and belongs to it from then on', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Save host' }).click()
  const form = page.getByRole('dialog', { name: 'Save host' })
  expect(await form.getByLabel('Kind of session').inputValue()).toBe('ssh')
  expect(await form.getByLabel('Address').inputValue()).toBe('deploy@web-01')
  await expectFocus(page, 'Name')
  await page.keyboard.type('Web server')
  await page.keyboard.press('Enter')

  await expect.poll(() => tabs(page)).toEqual(['Web server, connected'])
  await expectFocus(page, TERMINAL)
  expect(await page.getByRole('button', { name: 'Save host' }).count()).toBe(0)
  expect(await calls(page, 'addHost')).toEqual([
    ['addHost', { name: 'Web server', kind: 'ssh', address: 'deploy@web-01', notes: '' }]
  ])

  // The list goes to the session, and does not open another.
  await page.locator('[data-row="host-1"]').click()
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'open')).toHaveLength(1)

  // It stays the session of the host when it drops and connects again.
  await change(page, {
    state: 'waitingToReconnect',
    reason: 'connectionLost',
    attempt: 1,
    delayMilliseconds: 1000
  })
  await expect.poll(async () => (await tabs(page))[0]).toContain('Web server')
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Web server, connected'])
})

test('a serial session is saved with its port and the line settings in use', async () => {
  const page = await openReady((fake) => (fake.ports = ['COM3']))
  await page.getByLabel('Kind of session').selectOption('Serial')
  await page.getByText('Line settings').click()
  await page.getByLabel('Baud rate').selectOption('115200')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, connected)

  await page.getByRole('button', { name: 'Save host' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await calls(page, 'addHost')).length).toBe(1)
  const [[, details]] = await calls(page, 'addHost')
  const [[, , , , line]] = await calls(page, 'open')
  expect(details).toEqual({ name: '', kind: 'serial', address: 'COM3', line, notes: '' })
  expect(line).toHaveProperty('baudRate', 115200)
})

test('without saving, the session stays as it is, and the user goes back to it', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Save host' }).click()
  await page.getByRole('dialog', { name: 'Save host' }).waitFor()
  await page.keyboard.press('Escape')
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'addHost')).toEqual([])
  await page.getByRole('button', { name: 'Save host' }).waitFor()
})

test('the session of a saved host can be saved only after that host was deleted', async () => {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'switch-1', notes: '' }]
  })
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, connected)
  await page.getByRole('button', { name: 'End session' }).waitFor()
  expect(await page.getByRole('button', { name: 'Save host' }).count()).toBe(0)

  await page.getByRole('button', { name: 'Actions for Core' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'Save host' }).waitFor()
})

test('a host that is saved with another address does not get the session', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Save host' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Address').fill('deploy@web-02')
  await form.getByLabel('Name').fill('Web 2')
  await page.keyboard.press('Enter')

  await page.locator('[data-row="host-1"]').waitFor()
  await expectFocus(page, TERMINAL)
  expect(await tabs(page)).toEqual(['deploy@web-01, connected'])
  await page.getByRole('button', { name: 'Save host' }).waitFor()
})

test('a session whose address can hold a password goes on, and is saved only without that', async () => {
  const page = await openReady()
  await page.keyboard.type('deploy:hunter2@web-01')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, connected)
  await page.evaluate(() => (window.fake.hostRefusal = 1016))
  await page.getByRole('button', { name: 'Save host' }).click()
  const form = page.getByRole('dialog', { name: 'Save host' })
  await form.getByRole('button', { name: 'Save' }).click()
  await form.getByRole('alert').getByText('a password can follow the colon').waitFor()

  await page.evaluate(() => (window.fake.hostRefusal = undefined))
  await form.getByLabel('Address').fill('deploy@web-01')
  await page.keyboard.press('Enter')
  await page.locator('[data-row="host-1"]').waitFor()
  await expectFocus(page, TERMINAL)
  expect(await tabs(page)).toHaveLength(1)
})

test('a host that cannot be saved does not get the session', async () => {
  const page = await openConnected()
  await page.evaluate(() => (window.fake.hostRefusal = 1011))
  await page.getByRole('button', { name: 'Save host' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Web server')
  await page.keyboard.press('Enter')

  await page.getByRole('dialog').getByText('could not save the list').waitFor()
  await page.keyboard.press('Escape')
  await expectFocus(page, TERMINAL)
  expect(await tabs(page)).toEqual(['deploy@web-01, connected'])
})

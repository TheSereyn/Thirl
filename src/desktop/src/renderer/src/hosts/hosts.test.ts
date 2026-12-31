import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  connectedByTelnet,
  expectFocus,
  openAnother,
  openConnected,
  openReady,
  tabs,
  TERMINAL
} from '../../../../test/session'
import { defaultLine, type SessionStatus } from '../../../shared/session'

function panel(page: Page): ReturnType<Page['locator']> {
  return page.getByRole('navigation', { name: 'Hosts' })
}

/** What the list shows, a line for each host. */
async function listed(page: Page, list = 'Saved hosts'): Promise<string[]> {
  const rows = panel(page).getByRole('list', { name: list }).locator('[data-row]')
  const texts = await rows.allInnerTexts()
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

  await savedHost(page, 'Core switch').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  const [[, address, , kind]] = await calls(page, 'open')
  expect([address, kind]).toEqual(['admin@switch-1.example.com', 'ssh'])
  // In the tab that had no session yet.
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Core switch, connected'])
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
  await savedHost(page, 'COM4').click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  const [[, address, , kind, line]] = await calls(page, 'open')
  expect([address, kind, line]).toEqual(['COM4', 'serial', { ...defaultLine, baudRate: 115200 }])
})

test('a click opens a new tab when the current one has the session of another host', async () => {
  const page = await openConnected()
  await page.getByRole('button', { name: 'Add host' }).click()
  await page.getByRole('dialog').getByLabel('Kind of session').selectOption('Telnet')
  await page.getByLabel('Address').fill('console-1.example.com')
  await page.keyboard.press('Enter')

  await savedHost(page, 'console-1').dblclick()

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

test('a session that waits for a username keeps its tab when another host opens', async () => {
  const page = await openReady((fake) => {
    fake.hosts = ['switch-1', 'switch-2'].map((address) => ({
      id: address,
      name: '',
      kind: 'ssh',
      address,
      notes: ''
    }))
    fake.refusal = 1007
  })
  await savedHost(page, 'switch-1').click()
  await page.getByRole('dialog', { name: 'Who signs in?' }).getByText('switch-1').first().waitFor()

  await savedHost(page, 'switch-2').click()

  await expect.poll(() => tabs(page)).toEqual(['switch-1, needs you', 'switch-2, needs you'])
})

/** Opens the interface with the saved hosts alpha and beta, both over Telnet. */
function openWithHosts(): Promise<Page> {
  return openReady((fake) => {
    fake.hosts = ['alpha', 'beta'].map((name) => ({
      id: name,
      name,
      kind: 'telnet',
      address: `${name}.example.com`,
      notes: ''
    }))
  })
}

function savedHost(page: Page, name: string): ReturnType<Page['locator']> {
  return page.getByRole('list', { name: 'Saved hosts' }).getByRole('button', { name }).first()
}

/** Changes the session that was opened last, once there are this many. Before that, the change would go nowhere. */
async function changeNth(page: Page, count: number, status: SessionStatus): Promise<void> {
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(count)
  await change(page, status)
}

test('the open sessions show with their state, also those that are not saved', async () => {
  const page = await openConnected()
  expect(await listed(page, 'Open sessions')).toEqual(['deploy@web-01 | connected'])

  await openAnother(page, 'deploy@web-02')
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] }, 'session-1')
  await expect
    .poll(() => listed(page, 'Open sessions'))
    .toEqual(['deploy@web-01 | ended', 'deploy@web-02 | connected'])

  await panel(page).getByRole('button', { name: 'deploy@web-01' }).click()
  await page.getByRole('tab', { name: 'deploy@web-01', selected: true }).waitFor()
  const row = panel(page).getByRole('button', { name: 'deploy@web-01' })
  expect(await row.getAttribute('aria-current')).toBe('true')
})

test('a click on a saved host that is open goes to its session, and a double-click opens only one', async () => {
  const page = await openWithHosts()
  await savedHost(page, 'alpha').dblclick()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, connectedByTelnet)
  await savedHost(page, 'beta').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await change(page, connectedByTelnet)

  await savedHost(page, 'alpha').click()

  await page.getByRole('tab', { name: 'alpha', selected: true }).waitFor()
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'open')).toHaveLength(2)
})

test('a saved host whose session has ended opens a new one', async () => {
  const page = await openWithHosts()
  await savedHost(page, 'alpha').click()
  await changeNth(page, 1, connectedByTelnet)
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).waitFor()

  await savedHost(page, 'alpha').click()

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await expect.poll(() => listed(page, 'Open sessions')).toHaveLength(2)
})

test('a host that could not be reached is tried again in the same tab', async () => {
  const page = await openWithHosts()
  await savedHost(page, 'alpha').click()
  await changeNth(page, 1, { state: 'ended', reason: 'nameNotFound', signInMethods: [] })
  await expect.poll(() => tabs(page)).toEqual(['alpha, ended, not encrypted'])

  // From the list, and from the address that is still there.
  await savedHost(page, 'alpha').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await change(page, { state: 'ended', reason: 'nameNotFound', signInMethods: [] })
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(3)

  await expect.poll(() => tabs(page)).toEqual(['alpha, connecting, not encrypted'])
})

test('the menu of a saved host opens another session, with the mouse', async () => {
  const page = await openWithHosts()
  await savedHost(page, 'alpha').click()
  await changeNth(page, 1, connectedByTelnet)

  await savedHost(page, 'alpha').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Open another session' }).click()

  await expect.poll(() => listed(page, 'Open sessions')).toHaveLength(2)
  await change(page, connectedByTelnet)
  await panel(page).getByRole('button', { name: 'Actions for beta' }).click()
  await page.getByRole('menu', { name: 'Actions for beta' }).waitFor()
  await page.mouse.click(700, 300)
  await expect.poll(() => page.getByRole('menu').count()).toBe(0)
})

test('the list works from the keyboard: arrows move, Enter opens or goes there, and the menu key shows the menu', async () => {
  const page = await openWithHosts()
  const focused = page.locator(':focus')
  await page.keyboard.press('Control+Shift+L')
  await page.keyboard.press('Control+Shift+L')
  await expect.poll(() => focused.innerText()).toContain('alpha')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => focused.innerText()).toContain('beta')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page, 'open'))[0]?.[1]).toBe('beta.example.com')
  await change(page, connectedByTelnet)
  await expectFocus(page, TERMINAL)

  await page.keyboard.press('Control+Shift+L')
  await page.keyboard.press('Control+Shift+L')
  await expect.poll(() => focused.innerText()).toContain('connected')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Open another session' }).waitFor()
  await page.keyboard.press('Escape')
  await expect.poll(() => focused.innerText()).toContain('beta')
  await page.keyboard.press('Tab')
  expect(await focused.getAttribute('aria-label')).toBe('Actions for beta')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await expect.poll(() => listed(page, 'Open sessions')).toHaveLength(2)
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
  await expect.poll(() => focused.innerText()).toContain('deploy@web-01')
  await page.keyboard.press('Control+Shift+L')
  await page.keyboard.type('!')
  await expect
    .poll(async () => (await calls(page, 'write')).map((call) => call[2]).join(''))
    .toBe('ls!')
})

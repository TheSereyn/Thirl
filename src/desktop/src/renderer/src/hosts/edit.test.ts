import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  expectFocus,
  openReady,
  print,
  rows,
  tabs,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

const dropped: SessionStatus = {
  state: 'waitingToReconnect',
  reason: 'connectionLost',
  attempt: 1,
  delayMilliseconds: 8000
}

/** Opens the interface with the saved host Core, and a number of sessions with it. */
async function openCore(sessions = 1): Promise<Page> {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }]
  })
  await openSessions(page, 'Core', sessions)
  return page
}

async function openSessions(page: Page, name: string, sessions: number): Promise<void> {
  for (let count = 1; count <= sessions; count++) {
    await pick(page, name, 'Open another session')
    await expectOpened(page, count)
    await change(page, connected)
  }
  await expectFocus(page, TERMINAL)
}

async function pick(page: Page, name: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

/** Changes fields of the host in its form, and saves it. */
async function edit(page: Page, name: string, fields: Record<string, string>): Promise<void> {
  await pick(page, name, 'Edit')
  const form = page.getByRole('dialog', { name: 'Edit host' })
  for (const [label, value] of Object.entries(fields)) await form.getByLabel(label).fill(value)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => form.count()).toBe(0)
}

/** The addresses that the page opened a session with, once there are this many. */
async function expectOpened(page: Page, count: number): Promise<unknown[]> {
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(count)
  return (await calls(page, 'open')).map(([, address]) => address)
}

function sessionRows(page: Page): Promise<string[]> {
  return page.getByRole('list', { name: 'Open sessions' }).getByRole('button').allInnerTexts()
}

test('a new name, folder or notes apply at once, and nothing is asked', async () => {
  const page = await openCore()
  await edit(page, 'Core', { 'Name (optional)': 'Rack switch', 'Notes (optional)': 'Rack 4' })

  await expect.poll(() => tabs(page)).toEqual(['Rack switch, connected'])
  expect(await page.getByRole('dialog').count()).toBe(0)
  expect(await calls(page, 'close')).toEqual([])
  // It keeps the name when it drops.
  await change(page, dropped)
  await expect.poll(() => tabs(page)).toEqual(['Rack switch, reconnecting'])
})

test('keeping the session is the first choice, and leaves it with its earlier details', async () => {
  const page = await openCore()
  await edit(page, 'Core', { Address: 'admin@switch-2', 'Name (optional)': 'Edge' })
  const question = page.getByRole('dialog', { name: 'Restart the session with Edge?' })
  await question.getByText('ends what is running there').waitFor()
  await expect.poll(() => page.locator(':focus').innerText()).toBe('Keep current session')
  await page.keyboard.press('Enter')

  await expect.poll(() => question.count()).toBe(0)
  await expect.poll(() => tabs(page)).toEqual(['Edge, connected, earlier details'])
  expect(await sessionRows(page)).toEqual([expect.stringContaining('connected, earlier details')])
  await page.getByText('Connected to admin@switch-1').first().waitFor()
  await page.getByText('Uses earlier details').waitFor()
  await expectFocus(page, 'Actions for Edge')

  // The same after a drop, which the engine handles with the details that it has.
  await change(page, dropped)
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Edge, connected, earlier details'])
  expect(await calls(page, 'close')).toEqual([])
  expect(await expectOpened(page, 1)).toEqual(['admin@switch-1'])

  await pick(page, 'Edge', 'Open another session')
  expect(await expectOpened(page, 2)).toEqual(['admin@switch-1', 'admin@switch-2'])
  await expect.poll(async () => (await tabs(page))[1]).toBe('Edge, connecting')
})

test('a kept session that ended starts again with the new details', async () => {
  const page = await openCore()
  await edit(page, 'Core', { Address: 'admin@switch-2' })
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.fake.endOutput())
  await change(page, { state: 'ended', reason: 'shellEnded', signInMethods: [] })
  await expect.poll(() => tabs(page)).toEqual(['Core, ended'])

  await page.getByText('Reconnect uses its new details, for admin@switch-2').waitFor()
  await page.getByRole('button', { name: 'Reconnect' }).click()

  expect(await expectOpened(page, 2)).toEqual(['admin@switch-1', 'admin@switch-2'])
})

test('restarting ends the session first, and opens the new details in the same tab without a password', async () => {
  const page = await openCore()
  await print(page, 'old output')
  await expect.poll(() => rows(page)).toEqual(['old output'])
  await edit(page, 'Core', { Address: 'root@switch-2:2222' })
  await page.getByRole('button', { name: 'Restart session' }).click()

  expect(await expectOpened(page, 2)).toEqual(['admin@switch-1', 'root@switch-2:2222'])
  const all = await page.evaluate(() => window.fake.calls.map(([name, id]) => [name, id]))
  expect(all).toContainEqual(['close', 'session-1'])
  expect(all.findIndex(([name]) => name === 'close')).toBeLessThan(
    all.findLastIndex(([name]) => name === 'open')
  )
  // What the old session still says goes nowhere.
  await change(page, { state: 'ended', reason: 'closedByUser', signInMethods: [] }, 'session-1')
  await change(page, { state: 'awaitingPassword', again: false })
  await expect.poll(() => tabs(page)).toEqual(['Core, needs you'])
  await expectFocus(page, 'Password')
  expect(await calls(page, 'answerPassword')).toEqual([])

  await change(page, connected)
  await print(page, 'new output')
  await expect.poll(() => rows(page)).toEqual(['old output', 'new output'])
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
  await page.keyboard.type('x')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-2', 'x']])
})

/** Opens a session with Core that the engine has not opened yet, and restarts it for another address. */
async function restartWhileOpening(): Promise<Page> {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }]
    fake.beforeOpened = new Promise((resolve) => Object.assign(window, { letOpen: resolve }))
  })
  await pick(page, 'Core', 'Open another session')
  await expectOpened(page, 1)
  await edit(page, 'Core', { Address: 'admin@switch-2' })
  await page.getByRole('button', { name: 'Restart session' }).click()
  return page
}

function letOpen(page: Page): Promise<void> {
  return page.evaluate(() => (window as unknown as { letOpen: () => void }).letOpen())
}

test('of two restarts while a session is being opened, the last one counts', async () => {
  const page = await restartWhileOpening()
  await edit(page, 'Core', { Address: 'admin@switch-3' })
  await page.getByRole('button', { name: 'Restart session' }).click()
  await letOpen(page)

  // The first restart can still get its turn before the second one, but it never stays.
  await expect.poll(async () => (await calls(page, 'open')).at(-1)?.[1]).toBe('admin@switch-3')
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
})

test('a tab that closes while its restart waits opens no other session', async () => {
  const page = await restartWhileOpening()
  await page.keyboard.press('Control+Shift+W')
  await letOpen(page)

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
  await page.waitForTimeout(200)
  expect(await expectOpened(page, 1)).toEqual(['admin@switch-1'])
})

test('a new name does not bring back the news of a session that the user saw end', async () => {
  const page = await openCore()
  await change(page, { state: 'ended', reason: 'connectionLost', signInMethods: [] })
  await expect.poll(() => tabs(page)).toEqual(['Core, ended'])
  await page.getByRole('button', { name: 'New tab' }).last().click()
  await edit(page, 'Core', { 'Name (optional)': 'Edge' })

  await expect.poll(async () => (await tabs(page))[0]).toBe('Edge, ended')
  expect(await page.getByRole('button', { name: /needs? you/ }).count()).toBe(0)
})

test('a session that is still being opened can be restarted too', async () => {
  const page = await restartWhileOpening()
  await letOpen(page)

  expect(await expectOpened(page, 2)).toEqual(['admin@switch-1', 'admin@switch-2'])
  expect(await calls(page, 'close')).toEqual([['close', 'session-1']])
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
})

test('one answer counts for every open session of the host, and for no other', async () => {
  const page = await openCore(2)
  await page.getByRole('button', { name: 'New tab' }).last().click()
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await expectOpened(page, 3)
  await change(page, connected)
  await edit(page, 'Core', { Address: 'admin@switch-2' })
  const question = page.getByRole('dialog', { name: 'Restart 2 sessions with Core?' })
  await question.getByRole('button', { name: 'Restart 2 sessions' }).click()

  await expect
    .poll(async () => (await expectOpened(page, 5)).slice(3))
    .toEqual(['admin@switch-2', 'admin@switch-2'])
  expect(await calls(page, 'close')).toEqual([
    ['close', 'session-1'],
    ['close', 'session-2']
  ])
  // It goes to the first, which can need the user.
  await page.getByRole('tab', { name: 'Core', selected: true }).waitFor()
  await expect.poll(() => tabs(page)).toHaveLength(3)
})

test('a kept session is not asked about again after a change that needs no new one', async () => {
  const page = await openCore()
  await edit(page, 'Core', { Address: 'admin@switch-2' })
  await page.keyboard.press('Escape')
  await edit(page, 'Core', { 'Name (optional)': 'Edge' })

  await expect.poll(() => tabs(page)).toEqual(['Edge, connected, earlier details'])
  expect(await page.getByRole('dialog').count()).toBe(0)
})

test('going back to the earlier details takes the mark away, and asks nothing', async () => {
  const page = await openCore()
  await edit(page, 'Core', { Address: 'admin@switch-2' })
  await page.keyboard.press('Escape')
  await expect.poll(() => tabs(page)).toEqual(['Core, connected, earlier details'])
  await edit(page, 'Core', { Address: 'admin@switch-1' })

  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
  expect(await page.getByRole('dialog').count()).toBe(0)
})

test('a username that the user gave at the sign-in is no difference, also when it is saved later', async () => {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'switch-1', notes: '' }]
    fake.refusal = 1007
  })
  await pick(page, 'Core', 'Open another session')
  await page.getByRole('dialog', { name: 'Who signs in?' }).waitFor()
  await page.evaluate(() => (window.fake.refusal = undefined))
  await page.keyboard.type('admin')
  await page.keyboard.press('Enter')
  await expectOpened(page, 2)
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])

  await edit(page, 'Core', { Address: 'admin@switch-1' })
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
  expect(await page.getByRole('dialog').count()).toBe(0)
})

/** Opens the interface with a session on the saved serial port Console. */
async function openConsole(): Promise<Page> {
  const page = await openReady((fake) => {
    fake.ports = ['COM3']
    const line = { baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' }
    const start = { dtr: true, rts: true, pasteWaitMilliseconds: 50 }
    fake.hosts = [
      {
        id: 'a',
        name: 'Console',
        kind: 'serial',
        address: 'COM3',
        notes: '',
        line: { ...line, ...start } as never
      }
    ]
  })
  await openSessions(page, 'Console', 1)
  return page
}

test('the wait after pasted lines applies at once to an open serial session', async () => {
  const page = await openConsole()
  await pick(page, 'Console', 'Edit')
  await page.getByText('Line settings').click()
  await page.getByLabel('Wait after each pasted line').fill('200')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect.poll(() => calls(page, 'setPasteWait')).toEqual([['setPasteWait', 'session-1', 200]])
  await expect.poll(() => page.getByRole('dialog').count()).toBe(0)
  await expect.poll(() => tabs(page)).toEqual(['Console, connected'])
})

test('other line settings need a restart, and the wait still applies at once', async () => {
  const page = await openConsole()
  await pick(page, 'Console', 'Edit')
  await page.getByText('Line settings').click()
  await page.getByLabel('Baud rate').selectOption('115200')
  await page.getByLabel('Wait after each pasted line').fill('200')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Keep current session' }).click()

  await expect.poll(() => tabs(page)).toEqual(['Console, connected, earlier details'])
  await expect.poll(() => calls(page, 'setPasteWait')).toEqual([['setPasteWait', 'session-1', 200]])
})

test('a host without an open session is saved without a question', async () => {
  const page = await openCore()
  await change(page, { state: 'ended', reason: 'closedByUser', signInMethods: [] })
  await edit(page, 'Core', { Address: 'admin@switch-2' })

  await page.getByRole('button', { name: 'Reconnect' }).waitFor()
  expect(await page.getByRole('dialog').count()).toBe(0)
  await expect.poll(() => tabs(page)).toEqual(['Core, ended'])
})

import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  connectedByTelnet,
  expectFocus,
  openConnected,
  openReady,
  rows,
  said,
  tabs,
  TERMINAL
} from '../../../../test/session'
import type { Page } from '@playwright/test'

const kind = 'Kind of session'

/** Opens the interface with a Telnet session. */
async function openTelnet(): Promise<Page> {
  const page = await openReady()
  await page.getByLabel(kind).selectOption('Telnet')
  await page.getByLabel('Address').fill('console-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connecting' })
  await change(page, connectedByTelnet)
  await expectFocus(page, TERMINAL)
  return page
}

function badges(page: Page): Promise<string[]> {
  return page.getByText('Not encrypted', { exact: true }).allTextContents()
}

test('a new session is SSH unless the user chooses Telnet', async () => {
  const page = await openReady()
  await expectFocus(page, 'Address')
  expect(await page.getByLabel(kind).inputValue()).toBe('ssh')

  // From the keyboard, without the mouse.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Tab')
  await page.keyboard.type('console-01:2001')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => calls(page, 'open'))
    .toEqual([['open', 'console-01:2001', expect.anything(), 'telnet']])
})

test('a Telnet session is marked as not encrypted, in its tab and its pane, for as long as it is there', async () => {
  const page = await openTelnet()
  expect(await badges(page)).toHaveLength(2)
  expect(await tabs(page)).toEqual(['console-01, connected, not encrypted'])

  await change(page, {
    state: 'waitingToReconnect',
    reason: 'connectionLost',
    attempt: 1,
    delayMilliseconds: 8000
  })
  await expect.poll(() => tabs(page)).toEqual(['console-01, reconnecting, not encrypted'])
  expect(await badges(page)).toHaveLength(2)

  await change(page, { state: 'ended', reason: 'gaveUp', signInMethods: [] })
  await expect.poll(() => tabs(page)).toEqual(['console-01, ended, not encrypted'])
})

test('an SSH session is not marked, and has no break', async () => {
  const page = await openConnected()

  expect(await badges(page)).toEqual([])
  expect(await page.getByRole('button', { name: 'Send a break' }).count()).toBe(0)
  await page.keyboard.press('Control+Shift+B')
  expect(await calls(page, 'sendBreak')).toEqual([])
})

test('Ctrl+Shift+B and the button send a break, and nothing else', async () => {
  const page = await openTelnet()

  await page.keyboard.press('Control+Shift+B')
  await expect.poll(() => calls(page, 'sendBreak')).toEqual([['sendBreak', 'session-1']])
  await expect.poll(async () => (await said(page)).at(-1)).toBe('Sent a break.')

  await page.getByRole('button', { name: 'Send a break' }).click()
  await expect.poll(() => calls(page, 'sendBreak')).toHaveLength(2)
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'write')).toEqual([])
})

test('a new pane offers the same kind and address', async () => {
  const page = await openTelnet()

  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await page.keyboard.press('Enter')

  await expect.poll(() => calls(page, 'open')).toHaveLength(2)
  expect((await calls(page, 'open'))[1]).toEqual([
    'open',
    'console-01',
    expect.anything(),
    'telnet'
  ])
})

test('a new tab starts with SSH again', async () => {
  const page = await openTelnet()

  await page.keyboard.press('Control+Shift+T')
  await expectFocus(page, 'Address')

  expect(await page.getByLabel(kind).last().inputValue()).toBe('ssh')
})

test('says what is wrong with a username, and keeps the kind to correct it', async () => {
  const page = await openReady((fake) => (fake.refusal = 1009))
  await page.getByLabel(kind).selectOption('Telnet')
  await page.getByLabel('Address').fill('deploy@console-01')
  await page.keyboard.press('Enter')

  await page.getByRole('alert').getByText('Telnet knows no username').waitFor()
  expect(await page.getByLabel(kind).inputValue()).toBe('telnet')
  expect(await badges(page)).toEqual([])
})

test('Reconnect opens the same kind of session below the old output', async () => {
  const page = await openTelnet()
  await page.evaluate(() => window.fake.print('Switch>'))
  await expect.poll(() => rows(page)).toEqual(['Switch>'])
  await page.evaluate(() => window.fake.endOutput())
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()

  await expect.poll(() => calls(page, 'open')).toHaveLength(2)
  expect((await calls(page, 'open'))[1]?.[3]).toBe('telnet')
  await change(page, connected)
  await expect.poll(() => rows(page)).toContain('Switch>')
})

test.each([
  ['refused', 'accepts Telnet there'],
  ['failed', 'Check the address and the port']
] as const)('says nothing about SSH when a Telnet session ends with %s', async (reason, words) => {
  const page = await openReady()
  await page.getByLabel(kind).selectOption('Telnet')
  await page.getByLabel('Address').fill('console-01')
  await page.keyboard.press('Enter')

  await change(page, { state: 'ended', reason, signInMethods: [] })

  const text = await page.getByRole('alert').getByText(words).textContent()
  expect(text).not.toContain('SSH')
})

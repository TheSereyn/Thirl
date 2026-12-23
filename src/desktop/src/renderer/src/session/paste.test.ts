import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connected,
  connectedByTelnet,
  expectFocus,
  openReady,
  said,
  TERMINAL
} from '../../../../test/session'
import type { PasteProgress, SessionKind, SessionStatus } from '../../../shared/session'

const connectedBySerial: SessionStatus = {
  state: 'connected',
  protection: { kind: 'localSerial' },
  canBreak: true
}

async function openSession(kind: SessionKind, status: SessionStatus): Promise<Page> {
  const page = await openReady((fake) => (fake.ports = ['COM3']))
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByLabel('Kind of session').selectOption(kind)
  if (kind === 'serial') await page.getByText('9600 8N1').waitFor()
  else await page.getByLabel('Address').fill('web-01')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await change(page, status)
  await expectFocus(page, TERMINAL)
  return page
}

const openSerial = (): Promise<Page> => openSession('serial', connectedBySerial)

async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => navigator.clipboard.writeText(text), text)
  await page.keyboard.press('Control+Shift+V')
}

function progress(page: Page, progress?: PasteProgress): Promise<void> {
  return page.evaluate((progress) => window.fake.changePaste(progress), progress)
}

test('marks what is pasted into a serial session, and not what is typed', async () => {
  const page = await openSerial()

  await paste(page, 'one\ntwo')
  await page.keyboard.type('x')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'x']])
  expect(await calls(page, 'paste')).toEqual([['paste', 'session-1', 'one\rtwo']])
})

test('a paste into a serial session is cleaned and marked as everywhere', async () => {
  const page = await openSerial()
  await page.evaluate(() => window.fake.print('\x1b[?2004h$'))
  await expect.poll(() => page.locator('.xterm-rows').innerText()).toContain('$')

  await paste(page, 'one\x1b[201~\ntwo')

  await expect
    .poll(() => calls(page, 'paste'))
    .toEqual([['paste', 'session-1', '\x1b[200~one[201~\rtwo\x1b[201~']])
})

test.each<[SessionKind, SessionStatus]>([
  ['ssh', connected],
  ['telnet', connectedByTelnet]
])('a paste into a session of the kind %s goes out as before', async (kind, status) => {
  const page = await openSession(kind, status)

  await paste(page, 'one\ntwo')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'one\rtwo']])
  expect(await calls(page, 'paste')).toEqual([])
})

test('shows and says how far a paste is, until it is over', async () => {
  const page = await openSerial()

  await progress(page, { sent: 5, lines: 200 })

  const notice = page.getByRole('group', { name: 'Paste' })
  await notice.getByText('5 of 200 lines sent').waitFor()
  await expect.poll(() => said(page)).toContain('Pasting 200 lines.')
  // The user goes on typing.
  await expectFocus(page, TERMINAL)

  await progress(page, { sent: 200, lines: 200 })
  const bar = page.getByRole('progressbar', { name: '200 of 200 lines sent' })
  expect(await bar.evaluate((element: HTMLProgressElement) => element.position)).toBe(1)
  await progress(page)

  await notice.waitFor({ state: 'detached' })
  await expect.poll(() => said(page)).toContain('Pasted 200 lines.')
})

test('a paste is stopped from the keyboard, which goes back to the terminal', async () => {
  const page = await openSerial()
  await progress(page, { sent: 5, lines: 200 })
  const stop = page.getByRole('button', { name: 'Stop the paste' })
  await stop.waitFor()

  await page.keyboard.press('Control+F6')
  const hasFocus = (): Promise<boolean> =>
    stop.evaluate((button) => button === document.activeElement)
  for (let press = 0; press < 30 && !(await hasFocus()); press++) await page.keyboard.press('Tab')
  expect(await hasFocus()).toBe(true)
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'stopPaste')).toEqual([['stopPaste', 'session-1']])
  await progress(page, { sent: 7, lines: 200 })
  await progress(page)

  await expectFocus(page, TERMINAL)
  await expect.poll(() => said(page)).toContain('The paste stopped after 7 of 200 lines.')
})

test('the wait can be changed during a paste, and stays for Reconnect', async () => {
  const page = await openSerial()
  await progress(page, { sent: 5, lines: 200 })
  const wait = page.getByLabel('Wait after each pasted line')
  expect(await wait.inputValue()).toBe('50')

  // Not what is there while the user still types.
  await wait.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('1500')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await wait.focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('120')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'setPasteWait')).toEqual([['setPasteWait', 'session-1', 120]])
  await wait.fill('130')
  await page.keyboard.press('Tab')

  await expect
    .poll(() => calls(page, 'setPasteWait'))
    .toEqual([
      ['setPasteWait', 'session-1', 120],
      ['setPasteWait', 'session-1', 130]
    ])
  await page.evaluate(() => window.fake.endOutput())
  await change(page, { state: 'ended', reason: 'deviceRemoved', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(() => calls(page, 'open')).toHaveLength(2)
  expect((await calls(page, 'open'))[1]?.[4]).toMatchObject({ pasteWaitMilliseconds: 130 })
})

test('a session that ends takes the paste with it', async () => {
  const page = await openSerial()
  await progress(page, { sent: 5, lines: 200 })
  await page.getByRole('group', { name: 'Paste' }).waitFor()

  await change(page, { state: 'ended', reason: 'deviceRemoved', signInMethods: [] })

  await page.getByRole('group', { name: 'Paste' }).waitFor({ state: 'detached' })
})

test('the next paste is said after a session that ended during one', async () => {
  const page = await openSerial()
  await progress(page, { sent: 5, lines: 200 })
  await expect.poll(() => said(page)).toContain('Pasting 200 lines.')
  await page.evaluate(() => window.fake.endOutput())
  await change(page, { state: 'ended', reason: 'deviceRemoved', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(() => calls(page, 'open')).toHaveLength(2)
  await change(page, connectedBySerial)
  await expectFocus(page, TERMINAL)

  await progress(page, { sent: 0, lines: 1 })

  await expect.poll(() => said(page)).toContain('Pasting 1 line.')
  await page.getByText('0 of 1 line sent').waitFor()
  await progress(page, { sent: 1, lines: 1 })
  await progress(page)
  await expect.poll(() => said(page)).toContain('Pasted 1 line.')
})

test('a long paste is cut between lines, and its last mark stays whole', async () => {
  const page = await openSerial()
  await page.evaluate(() => window.fake.print('\x1b[?2004h$'))
  await expect.poll(() => page.locator('.xterm-rows').innerText()).toContain('$')
  const line = 'x'.repeat(99)

  // The engine takes 262,144 bytes at once, which is in the middle of a line here.
  await paste(page, `${line}\n`.repeat(2700))

  await expect.poll(() => calls(page, 'paste')).toHaveLength(2)
  const [first, second] = (await calls(page, 'paste')).map((call) => String(call[2]))
  expect(first).toBe(`\x1b[200~${`${line}\r`.repeat(2621)}`)
  expect(second).toBe(`${`${line}\r`.repeat(79)}\x1b[201~`)
})

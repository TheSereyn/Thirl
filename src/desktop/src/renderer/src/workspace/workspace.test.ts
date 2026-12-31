import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connect,
  expectFocus,
  hostKey,
  openAnother,
  openConnected,
  openReady,
  print,
  rows,
  said,
  tabs,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

function sentTo(page: Page, id: string): Promise<string> {
  return calls(page, 'write').then((all) =>
    all
      .filter((call) => call[1] === id)
      .map((call) => call[2])
      .join('')
  )
}

test('New tab opens a tab with the address field focused, from the keyboard and the mouse', async () => {
  const page = await openConnected()

  await page.keyboard.press('Control+Shift+T')
  await expectFocus(page, 'Address')
  await page.getByRole('button', { name: 'New tab' }).click()
  await expectFocus(page, 'Address')

  expect(await tabs(page)).toEqual([
    'deploy@web-01, connected',
    'New tab, not connected',
    'New tab, not connected'
  ])
  // The keys were for Thirl.
  expect(await calls(page, 'write')).toEqual([])
})

test('two sessions keep their own output, keys and changes', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await print(page, 'output of two', 'session-2')
  await print(page, 'output of one', 'session-1')
  await expect.poll(() => rows(page)).toEqual(['output of two'])
  await page.keyboard.type('two')

  await page.keyboard.press('Control+Tab')
  await expectFocus(page, TERMINAL)
  await expect.poll(() => rows(page)).toEqual(['output of one'])
  await page.keyboard.type('one')

  await expect.poll(() => sentTo(page, 'session-1')).toBe('one')
  expect(await sentTo(page, 'session-2')).toBe('two')
})

test('a change that arrives before the answer to open reaches its own tab', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+T')
  const answer = await page.evaluateHandle(() => {
    let release = (): void => {}
    window.fake.beforeOpened = new Promise((resolve) => (release = resolve))
    return { release }
  })
  await page.keyboard.type('deploy@web-02')
  await page.keyboard.press('Enter')

  await change(page, { state: 'awaitingHostKey', hostKey }, 'session-2')
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] }, 'session-1')
  expect(await page.getByRole('dialog').count()).toBe(0)
  await answer.evaluate(({ release }) => release())

  await page.getByRole('dialog', { name: 'Is this the right host?' }).waitFor()
  expect(await tabs(page)).toEqual(['deploy@web-01, ended', 'deploy@web-02, needs you'])
})

test('a session that asks who signs in says so in its tab', async () => {
  const page = await openReady()
  await page.evaluate(() => (window.fake.refusal = 1007))
  await page.keyboard.type('web-01')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Who signs in?' }).waitFor()

  expect(await tabs(page)).toEqual(['web-01, needs you'])
})

test('a host cannot rename its tab', async () => {
  const page = await openConnected()

  await print(page, '\x1b]0;evil\x07\x1b]2;evil\x07done', 'session-1')
  await expect.poll(() => rows(page)).toEqual(['done'])

  expect(await tabs(page)).toEqual(['deploy@web-01, connected'])
})

test('Ctrl+Tab and Ctrl+Shift+Tab go round the tabs', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await openAnother(page, 'deploy@web-03')
  const current = page.getByRole('tab', { selected: true })

  const visited: string[] = []
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(`Control+${key}`)
    visited.push((await current.getAttribute('aria-label')) ?? '')
  }

  expect(visited.map((name) => name.slice(0, 13))).toEqual([
    ...['deploy@web-01', 'deploy@web-02', 'deploy@web-01', 'deploy@web-03']
  ])
  expect(await calls(page, 'write')).toEqual([])
})

test('a hidden terminal is not made again, keeps its size, and gets the new one when it shows', async () => {
  const page = await openConnected()
  await print(page, 'before', 'session-1')
  await expect.poll(() => rows(page)).toEqual(['before'])
  const terminal = await page.locator('.xterm').elementHandle()
  await openAnother(page, 'deploy@web-02')
  const resizes = async (): Promise<unknown[]> =>
    (await calls(page, 'resize')).filter((call) => call[1] === 'session-1').map((call) => call[2])
  const before = await resizes()

  await page.setViewportSize({ width: 700, height: 400 })
  await expect
    .poll(async () => (await calls(page, 'resize')).filter((call) => call[1] === 'session-2'))
    .toHaveLength(2)
  await print(page, ' and after', 'session-1')
  expect(await resizes()).toEqual(before)
  await page.keyboard.press('Control+Tab')

  await expect.poll(async () => (await resizes()).length).toBe(before.length + 1)
  await expect.poll(() => rows(page)).toEqual(['before and after'])
  expect(await terminal?.evaluate((element) => element.isConnected)).toBe(true)
})

test('a hidden session goes on reading, so that a program on its host does not wait', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')

  await page.evaluate(() => {
    for (let index = 1; index <= 100; index++) window.fake.print(`line ${index}\r\n`, 'session-1')
  })

  await expect.poll(() => page.evaluate(() => window.fake.unread('session-1'))).toBe(0)
  await page.keyboard.press('Control+Tab')
  await expect.poll(async () => (await rows(page)).at(-1)).toBe('line 100')
})

test('a prompt in a hidden tab leaves the focus alone, and gets it when the user comes', async () => {
  const page = await openReady()
  await connect(page)
  await openAnother(page, 'deploy@web-02')

  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')
  await expect.poll(() => tabs(page)).toContain('deploy@web-01, needs you')
  await page.keyboard.type('ls')
  await expect.poll(() => sentTo(page, 'session-2')).toBe('ls')
  expect(await page.getByLabel('Password for deploy@web-01').isVisible()).toBe(false)

  await page.keyboard.press('Control+Tab')
  await expectFocus(page, 'Password for deploy@web-01')
})

test('Ctrl+Shift+W closes a tab without a session at once, and goes to its neighbour', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+T')
  await expectFocus(page, 'Address')

  await page.keyboard.press('Control+Shift+W')

  await expectFocus(page, TERMINAL)
  expect(await tabs(page)).toEqual(['deploy@web-01, connected'])
})

test('Ctrl+Shift+W asks before it ends a session, and Enter or Escape keeps it', async () => {
  const page = await openConnected()
  await print(page, 'still here', 'session-1')
  const question = page.getByRole('alertdialog', { name: 'End the session with deploy@web-01?' })

  await page.keyboard.press('Control+Shift+W')
  await question.waitFor()
  await expect.poll(() => rows(page)).toEqual(['still here'])
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expectFocus(page, TERMINAL)
  await page.keyboard.press('Control+Shift+W')
  await question.waitFor()
  await page.keyboard.press('Escape')
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'close')).toEqual([])

  await page.keyboard.press('Control+Shift+W')
  await question.waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
  // The last tab gives way to an empty one.
  await expect.poll(() => tabs(page)).toEqual(['New tab, not connected'])
  await expectFocus(page, 'Address')
})

test('the question about closing goes away when the session ends by itself', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+W')
  await page.getByRole('alertdialog').waitFor()

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('alert').getByText('closed the connection').waitFor()
  expect(await page.getByRole('alertdialog').count()).toBe(0)
  await page.keyboard.press('Control+Shift+W')

  await expect.poll(() => tabs(page)).toEqual(['New tab, not connected'])
})

test('the mouse closes any tab, and asks in that tab when it is connected', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+T')
  await expectFocus(page, 'Address')

  await page.getByTitle('Close deploy@web-01').click()

  await page.getByRole('alertdialog', { name: 'End the session with deploy@web-01?' }).waitFor()
  await page.getByRole('button', { name: 'End the session and close' }).click()
  await expect.poll(() => tabs(page)).toEqual(['New tab, not connected'])
  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

test('after an engine crash every session has ended, and offers Reconnect', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')

  const status: SessionStatus = { state: 'ended', reason: 'engineStopped', signInMethods: [] }
  await change(page, status, 'session-1')
  await change(page, status, 'session-2')

  await expect.poll(() => tabs(page)).toEqual(['deploy@web-01, ended', 'deploy@web-02, ended'])
  await page.getByRole('button', { name: 'Reconnect' }).waitFor()
  await page.keyboard.press('Control+Tab')
  // A screen reader reads the reason with the notice, because that gets the focus.
  const notice = page.getByRole('form', { name: 'Session ended', description: /deploy@web-01/ })
  await expect.poll(() => notice.evaluate((it) => it === document.activeElement)).toBe(true)
  await page.getByRole('button', { name: 'Reconnect' }).waitFor()
})

test('the tabs work from the keyboard: arrows pass them, Enter goes to one, Delete closes it', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await openAnother(page, 'deploy@web-03')
  const focused = page.locator(':focus')

  await page.keyboard.press('Control+F6')
  expect(await focused.getAttribute('aria-label')).toBe('deploy@web-03, connected')
  await page.keyboard.press('ArrowRight')
  expect(await focused.getAttribute('aria-label')).toBe('deploy@web-01, connected')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expectFocus(page, TERMINAL)
  await page.getByRole('tab', { selected: true, name: 'deploy@web-02' }).waitFor()

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] }, 'session-1')
  await page.keyboard.press('Control+F6')
  await page.keyboard.press('Home')
  await page.keyboard.press('Delete')
  await expect
    .poll(() => tabs(page))
    .toEqual(['deploy@web-02, connected', 'deploy@web-03, connected'])
  await expectFocus(page, TERMINAL)
})

test('a screen reader hears where the user goes, and what matters in other tabs', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')

  await page.keyboard.press('Control+Tab')
  await expect.poll(() => said(page)).toContain('deploy@web-01, connected. Tab 1 of 2.')

  await change(page, { state: 'ended', reason: 'connectionLost', signInMethods: [] }, 'session-2')
  await expect
    .poll(async () => (await said(page)).at(-1))
    .toContain('The connection to deploy@web-02 was lost')

  await page.keyboard.press('Control+Shift+T')
  await page.keyboard.type('deploy@web-03')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+Tab')
  await change(page, { state: 'awaitingPassword', again: false }, 'session-3')
  await expect
    .poll(async () => (await said(page)).at(-1), { timeout: 5000 })
    .toBe('deploy@web-03 needs you.')
}, 15_000)

test('a screen reader gets only the output of the tab in use', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await page.getByRole('button', { name: 'Screen reader mode' }).click()
  const readable = page.locator('.xterm-accessibility')
  await expect.poll(() => readable.count()).toBe(1)

  await print(page, 'from one', 'session-1')
  await print(page, 'from two', 'session-2')
  await readable.getByText('from two').first().waitFor()
  expect(await readable.getByText('from one').count()).toBe(0)

  await page.keyboard.press('Control+Tab')
  await readable.getByText('from one').first().waitFor()
  expect(await readable.getByText('from two').count()).toBe(0)
})

test('a click on the bar of a session leaves the keys in it', async () => {
  const page = await openConnected()

  await page.getByText('Connected to deploy@web-01').first().click()
  await page.keyboard.type('x')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'x']])
})

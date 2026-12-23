import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  change,
  expectFocus,
  keyExchange,
  openAnother,
  openConnected,
  said,
  TERMINAL
} from '../../../../test/session'
import type { EndReason, SessionStatus } from '../../../shared/session'

const dropped: SessionStatus = {
  state: 'waitingToReconnect',
  reason: 'connectionLost',
  attempt: 1,
  delayMilliseconds: 8000
}

function ended(reason: EndReason): SessionStatus {
  return { state: 'ended', reason, signInMethods: [] }
}

/** What the window counts, or nothing. */
function counts(page: Page): Promise<string[]> {
  return page.getByRole('banner').getByTitle('Go to the next one').allInnerTexts()
}

/** Connects sessions in tabs of their own. The user is in the last one. */
async function openMany(count: number): Promise<Page> {
  const page = await openConnected()
  for (let number = 2; number <= count; number++) await openAnother(page, `deploy@web-0${number}`)
  return page
}

/** Which tab shows, counted from 1. */
function current(page: Page): Promise<number> {
  return page
    .getByRole('tab')
    .evaluateAll((all) => all.findIndex((tab) => tab.ariaSelected === 'true') + 1)
}

test('counts the sessions in hidden tabs that reconnect or need the user', async () => {
  const page = await openMany(4)
  expect(await counts(page)).toEqual([])

  await change(page, dropped, 'session-1')
  await change(page, dropped, 'session-2')
  await expect.poll(() => counts(page)).toEqual(['2 reconnecting'])
  await change(page, { state: 'awaitingPassword', again: false }, 'session-3')
  await expect.poll(() => counts(page)).toEqual(['2 reconnecting, 1 needs you'])
  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')
  await expect.poll(() => counts(page)).toEqual(['1 reconnecting, 2 need you'])

  for (const id of ['session-1', 'session-2', 'session-3']) {
    await change(page, { state: 'connected', keyExchange }, id)
  }
  await expect.poll(() => counts(page)).toEqual([])
})

test.each<[EndReason, string[]]>([
  ['gaveUp', ['1 needs you']],
  ['closedByHost', ['1 needs you']],
  ['engineStopped', ['1 needs you']],
  ['signInFailed', ['1 needs you']],
  ['shellEnded', []],
  ['closedByUser', []]
])('a hidden session that ended with %s gives %j', async (reason, expected) => {
  const page = await openMany(3)
  await change(page, dropped, 'session-2')
  await change(page, ended(reason), 'session-1')

  await expect.poll(() => counts(page)).toEqual([['1 reconnecting', ...expected].join(', ')])
})

test('an end that the user has seen no longer counts', async () => {
  const page = await openMany(2)
  // Here the notice in the pane says it.
  await change(page, ended('connectionLost'), 'session-2')
  await page.getByRole('alert').getByText('was lost').waitFor()
  expect(await counts(page)).toEqual([])

  await change(page, ended('connectionLost'), 'session-1')
  await expect.poll(() => counts(page)).toEqual(['1 needs you'])
  await page.keyboard.press('Control+Tab')
  await expect.poll(() => counts(page)).toEqual([])
  await page.keyboard.press('Control+Tab')
  expect(await counts(page)).toEqual([])
})

test('pressing the counts goes round the sessions that need the user', async () => {
  const page = await openMany(4)
  await change(page, dropped, 'session-1')
  await change(page, { state: 'awaitingPassword', again: false }, 'session-2')
  await change(page, { state: 'awaitingPassword', again: false }, 'session-3')
  const button = page.getByTitle('Go to the next one')

  await button.click()
  await expect.poll(() => current(page)).toBe(2)
  await expect
    .poll(() => page.getByRole('dialog').evaluate((it) => it.contains(document.activeElement)))
    .toBe(true)

  await button.click()
  await expect.poll(() => current(page)).toBe(3)
  await button.click()
  await expect.poll(() => current(page)).toBe(2)
})

test('from the keyboard, the counts go to a reconnecting session when none needs the user', async () => {
  const page = await openMany(3)
  await change(page, dropped, 'session-1')
  await change(page, dropped, 'session-2')
  await page.getByTitle('Go to the next one').waitFor()

  await page.keyboard.press('Control+F6')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  await expect.poll(() => current(page)).toBe(1)
  await expectFocus(page, 'Reconnecting')
  await page.getByTitle('Go to the next one').click()
  await expect.poll(() => current(page)).toBe(2)
})

test('goes to another pane of the same tab, and into the right pane of a hidden one', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connected', keyExchange })
  await expectFocus(page, TERMINAL)
  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')

  await page.getByTitle('Go to the next one').click()
  const inPane = (name: string): Promise<boolean> =>
    page
      .getByRole('group', { name, exact: true })
      .evaluate((pane) => pane.contains(document.activeElement))
  await expect.poll(() => inPane('deploy@web-01, needs you')).toBe(true)

  await openAnother(page, 'deploy@web-02')
  await change(page, ended('connectionLost'), 'session-2')
  await change(page, { state: 'connected', keyExchange }, 'session-1')
  await page.getByTitle('Go to the next one').click()
  await expect.poll(() => inPane('deploy@web-01, ended')).toBe(true)
})

test('gives the focus back to the pane when the counts go away under it', async () => {
  const page = await openMany(2)
  await change(page, dropped, 'session-1')
  await page.getByTitle('Go to the next one').focus()

  await change(page, { state: 'connected', keyExchange }, 'session-1')

  await expectFocus(page, TERMINAL)
})

test('a screen reader hears one message when many sessions drop together', async () => {
  const page = await openMany(6)
  // Without what it said while they opened.
  const news = async (): Promise<string[]> =>
    (await said(page)).filter((text) => /lost|need|again/i.test(text))

  for (let id = 1; id <= 5; id++) await change(page, dropped, `session-${id}`)

  const lost = '5 sessions lost their connection. Trying again.'
  await expect.poll(news).toEqual([lost])
  // What follows soon after waits, and becomes one message for each kind. The first one only counts where it is now.
  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')
  await change(page, { state: 'connected', keyExchange }, 'session-1')
  for (let id = 2; id <= 5; id++) {
    await change(page, { state: 'awaitingPassword', again: false }, `session-${id}`)
  }
  await expect
    .poll(news, { timeout: 6000 })
    .toEqual([lost, 'Connected to deploy@web-01 again.', '4 sessions need you.'])
}, 20_000)

test.each([1100, 480])(
  'leaves the tab in use and all buttons in view, %i pixels wide',
  async (width) => {
    const page = await openMany(3)
    await page.setViewportSize({ width, height: 600 })

    await change(page, dropped, 'session-1')
    await change(page, { state: 'awaitingPassword', again: false }, 'session-2')
    await page.getByTitle('Go to the next one').waitFor()

    const isInView = (element: Element): boolean => {
      const { left, right } = element.getBoundingClientRect()
      const { left: start, right: end } = (
        element.closest('[role=tablist]') ?? document.documentElement
      ).getBoundingClientRect()
      return left >= start - 1 && right <= end + 1
    }
    const tab = page.getByRole('tab', { selected: true })
    await expect.poll(() => tab.evaluate(isInView)).toBe(true)
    const buttons = page.getByRole('banner').getByRole('button')
    for (const button of await buttons.all()) expect(await button.evaluate(isInView)).toBe(true)
  }
)

test('a screen reader hears one message when all panes of a tab end together', async () => {
  const page = await openConnected()
  for (let pane = 2; pane <= 4; pane++) {
    await page.keyboard.press('Control+Shift+D')
    await expectFocus(page, 'Address')
    await page.keyboard.press('Enter')
    await change(page, { state: 'connected', keyExchange })
    await expectFocus(page, TERMINAL)
  }

  for (let id = 1; id <= 4; id++) await change(page, ended('engineStopped'), `session-${id}`)

  // The pane in use says it itself.
  await expect
    .poll(async () => (await said(page)).at(-1), { timeout: 5000 })
    .toBe('3 sessions have ended.')
  expect(await page.getByRole('alert').count()).toBe(1)
})

test('a screen reader hears nothing about what is over before its turn', async () => {
  const page = await openMany(4)
  await change(page, dropped, 'session-1')
  const heard = async (): Promise<string> => (await said(page)).join(' ')
  await expect.poll(heard).toContain('Lost the connection to deploy@web-01')

  await change(page, { state: 'awaitingPassword', again: false }, 'session-3')
  await page.getByTitle('Close deploy@web-03').click()
  await change(page, dropped, 'session-2')
  await page.getByRole('tab', { name: 'deploy@web-02' }).click()
  await change(page, { state: 'connected', keyExchange }, 'session-2')
  await change(page, ended('connectionLost'), 'session-1')

  await expect.poll(heard, { timeout: 5000 }).toContain('connection to deploy@web-01 was lost')
  expect(await heard()).toContain('Connected to deploy@web-02 again.')
  expect(await heard()).not.toContain('deploy@web-03 needs you')
  expect(await heard()).not.toContain('Lost the connection to deploy@web-02')
}, 15_000)

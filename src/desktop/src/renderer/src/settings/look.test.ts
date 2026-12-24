import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { openInterface } from '../../../../test/interface'
import {
  calls,
  change,
  connected,
  expectFocus,
  openAnother,
  openConnected,
  openReady,
  print,
  screen,
  TERMINAL
} from '../../../../test/session'

async function openSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('dialog', { name: 'Settings' }).waitFor()
}

/** The colours and font that the terminal which shows draws with. */
function look(
  page: Page
): Promise<{ background: string; colour: string; font: string; size: string }> {
  return page
    .locator('.xterm-rows')
    .filter({ visible: true })
    .evaluate((rows) => {
      const { color, fontFamily, fontSize } = getComputedStyle(rows)
      const behind = rows.closest('.xterm')!.querySelector('.xterm-scrollable-element')!
      return {
        background: getComputedStyle(behind).backgroundColor,
        colour: color,
        font: fontFamily,
        size: fontSize
      }
    })
}

/** The height of a row in the terminal that shows, in pixels. */
function rowHeight(page: Page): Promise<number> {
  return page
    .locator('.xterm-rows')
    .filter({ visible: true })
    .evaluate((rows) => rows.firstElementChild!.getBoundingClientRect().height)
}

const thirl = 'rgb(13, 21, 34)'
const dracula = 'rgb(40, 42, 54)'

test('a scheme changes every terminal at once, and nothing around it', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  const around = (): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect((await look(page)).background).toBe(thirl)

  await openSettings(page)
  await page.getByRole('radio', { name: 'Dracula' }).check()

  await expect.poll(async () => (await look(page)).background).toBe(dracula)
  expect(await around()).toBe(thirl)
  expect(await calls(page, 'change')).toEqual([['change', { terminalScheme: 'dracula' }]])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Tab')
  await expect.poll(async () => (await look(page)).background).toBe(dracula)
})

test('starts with the look as it was left', async () => {
  const page = await openReady((fake) => {
    Object.assign(fake.stored.settings, {
      terminalScheme: 'gruvboxDark',
      terminalFont: 'Inter',
      terminalFontSize: 20
    })
  })
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await change(page, connected)
  await print(page, 'hello')

  await expect.poll(() => screen(page)).toBe('hello')
  expect(await look(page)).toMatchObject({ background: 'rgb(40, 40, 40)', size: '20px' })
  expect((await look(page)).font).toMatch(/^"?Inter"?, "Cascadia Mono"/)
  await openSettings(page)
  expect(await page.getByRole('radio', { name: 'Gruvbox Dark' }).isChecked()).toBe(true)
  expect(await page.getByLabel('Font', { exact: true }).inputValue()).toBe('Inter')
  expect(await page.getByLabel('Font size').inputValue()).toBe('20')
})

test('a key counts from the moment that the settings close', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await openSettings(page)

  // In one go, because the browser reports only later that they closed. A busy one can take a while.
  await page.evaluate(() => {
    const press = (): boolean =>
      dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab', ctrlKey: true, cancelable: true }))
    press()
    document.querySelector('dialog')!.close()
    press()
  })

  await page.getByRole('dialog').waitFor({ state: 'detached' })
  // Only the second one moved on, or it would be back at the last tab.
  await expect
    .poll(() => page.getByRole('tab', { selected: true }).getAttribute('aria-label'))
    .toContain('web-01')
  await expectFocus(page, TERMINAL)
})

test('a larger font leaves room for fewer characters, and every host hears of it', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  const sizes = async (id: string): Promise<{ columns: number; rows: number }[]> =>
    (await calls(page, 'resize'))
      .filter((call) => call[1] === id)
      .map((call) => call[2] as { columns: number; rows: number })
  await openSettings(page)
  const before = (await sizes('session-2')).length

  await page.getByLabel('Font size').fill('28')

  await expect.poll(async () => (await look(page)).size).toBe('28px')
  await expect.poll(async () => (await sizes('session-2')).length).toBeGreaterThan(before)
  const larger = (await sizes('session-2')).at(-1)!

  // The hidden one has no size of its own until it shows.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Tab')
  await expect.poll(async () => (await sizes('session-1')).at(-1)).toEqual(larger)
  expect((await look(page)).size).toBe('28px')
})

test('takes no font size outside the limits', async () => {
  const page = await openConnected()
  await openSettings(page)
  const size = page.getByLabel('Font size')

  for (const wrong of ['7', '33', '', '14.5']) await size.fill(wrong)
  await size.press('Tab')

  expect(await size.inputValue()).toBe('14')
  expect(await calls(page, 'change')).toEqual([])
  expect((await look(page)).size).toBe('14px')
})

test('more line spacing gives higher rows, and the host hears that fewer fit', async () => {
  const page = await openConnected()
  await openSettings(page)
  const spacing = page.getByLabel('Line spacing')
  const rows = async (): Promise<number> =>
    ((await calls(page, 'resize')).at(-1)![2] as { rows: number }).rows
  expect(await spacing.inputValue()).toBe('1.2')
  const usual = await rowHeight(page)

  await spacing.fill('1')
  await expect.poll(() => rowHeight(page)).toBeLessThan(usual)
  const tight = await rowHeight(page)
  const most = await rows()
  await spacing.fill('2')

  await expect.poll(() => rowHeight(page)).toBeCloseTo(2 * tight, 0)
  await expect.poll(rows).toBeLessThanOrEqual(Math.ceil(most / 2))
  expect((await look(page)).size).toBe('14px')
  expect(await calls(page, 'change')).toEqual([
    ['change', { terminalLineHeight: 1 }],
    ['change', { terminalLineHeight: 2 }]
  ])
})

test('takes no line spacing outside the limits', async () => {
  const page = await openConnected()
  await openSettings(page)
  const spacing = page.getByLabel('Line spacing')
  const before = await rowHeight(page)

  for (const wrong of ['0.9', '2.1', '']) await spacing.fill(wrong)
  await spacing.press('Tab')

  expect(await spacing.inputValue()).toBe('1.2')
  expect(await calls(page, 'change')).toEqual([])
  expect(await rowHeight(page)).toBe(before)
})

test('shows a font before it is used, and says when it is not installed', async () => {
  const page = await openConnected()
  await openSettings(page)
  const field = page.getByLabel('Font', { exact: true })
  const status = page.getByRole('dialog').locator('form').getByRole('status')
  const preview = page.getByTestId('preview')
  const previewFont = (): Promise<string> =>
    preview.evaluate((one) => getComputedStyle(one).fontFamily)
  expect(await field.inputValue()).toBe('')
  await expect.poll(() => status.innerText()).toBe('Thirl uses Cascadia Mono.')

  await field.fill('Inter')
  await expect.poll(() => status.innerText()).toBe('Inter is installed.')
  expect(await previewFont()).toMatch(/^"?Inter"?,/)
  expect((await look(page)).font).not.toContain('Inter')
  expect(await calls(page, 'change')).toEqual([])
  await field.press('Enter')
  await expect.poll(async () => (await look(page)).font).toContain('Inter')
  await expect.poll(() => status.innerText()).toBe('Thirl uses Inter.')

  await field.fill('No Such "Font')
  await expect.poll(() => status.innerText()).toBe('No Such "Font is not installed.')
  await page.getByRole('button', { name: 'Use this font' }).click()
  await expect
    .poll(() => status.innerText())
    .toBe('No Such "Font is not installed, so Thirl uses Cascadia Mono.')
  await expect.poll(async () => (await look(page)).font).toContain('No Such \\"Font')
  expect((await look(page)).font).toContain('"Cascadia Mono"')
  expect(await calls(page, 'change')).toEqual([
    ['change', { terminalFont: 'Inter' }],
    ['change', { terminalFont: 'No Such "Font' }]
  ])
})

test('can be used with the keyboard, and gives the focus back to the session', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+F6')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const focused = page.locator(':focus')
  expect(await focused.innerText()).toBe('Settings')
  await page.keyboard.press('Enter')

  await expectFocus(page, 'Thirl')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => page.getByRole('radio', { name: 'Gruvbox Dark' }).isChecked()).toBe(true)
  // Those for tabs and panes do nothing behind it.
  await page.keyboard.press('Control+Shift+T')
  await page.keyboard.press('Escape')

  await expect.poll(() => page.getByRole('dialog').count()).toBe(0)
  await expectFocus(page, TERMINAL)
  expect(await page.getByRole('tab').count()).toBe(1)
  expect(await calls(page, 'write')).toEqual([])
})

test('says so in the settings when a change could not be saved', async () => {
  const page = await openReady((fake) => {
    fake.canSave = false
  })
  await openSettings(page)

  await page.getByRole('radio', { name: 'Dracula' }).check()

  const notice = page.getByRole('dialog').getByRole('alert')
  await notice.getByText('could not save').waitFor()
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await expect.poll(() => notice.count()).toBe(0)
  expect(await page.getByRole('dialog').count()).toBe(1)
})

test('says what happens in the sessions while it is open', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await openSettings(page)

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] }, 'session-1')

  const news = page.getByRole('dialog').getByRole('status').getByText('deploy@web-01')
  await expect.poll(() => news.last().innerText()).toMatch(/deploy@web-01.*(ended|closed)/)
})

test('shows the settings that arrive after it opened', async () => {
  const page = await openInterface((fake) => {
    fake.status = { state: 'starting' }
    Object.assign(fake.stored.settings, { terminalFont: 'Inter', terminalFontSize: 20 })
  })
  await openSettings(page)
  expect(await page.getByLabel('Font size').inputValue()).toBe('14')

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '1.0' }))

  await expect.poll(() => page.getByLabel('Font size').inputValue()).toBe('20')
  expect(await page.getByLabel('Font', { exact: true }).inputValue()).toBe('Inter')
})

test('has screen reader mode too', async () => {
  const page = await openConnected()
  await openSettings(page)

  await page.getByRole('checkbox', { name: 'Screen reader mode' }).check()

  await expect.poll(() => page.locator('.xterm-accessibility').count()).toBe(1)
  expect(await calls(page, 'change')).toEqual([['change', { screenReaderMode: true }]])
  await page.getByRole('button', { name: 'Close' }).click()
  await expectFocus(page, TERMINAL)
})

test('a prompt that comes meanwhile gets the focus afterwards', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await change(page, { state: 'awaitingPassword', again: false })
  await openSettings(page)
  await change(page, { state: 'awaitingPassword', again: true })
  await page.getByRole('radio', { name: 'Dracula' }).check()

  await page.keyboard.press('Escape')

  await expectFocus(page, 'Password for deploy@web-02')
})

test('the matches of a search get the colours of the new scheme', async () => {
  const page = await openConnected()
  await print(page, 'match')
  await page.keyboard.press('Control+Shift+F')
  await page.keyboard.type('match')
  const line = page.locator('.xterm-find-result-decoration[style*=outline]')
  const colour = (): Promise<string> => line.evaluate((one) => getComputedStyle(one).outlineColor)
  await expect.poll(colour).toBe('rgb(255, 210, 133)')

  await openSettings(page)
  await page.getByRole('radio', { name: 'High contrast' }).check()

  // After the add-on has searched again.
  await expect.poll(colour, { timeout: 4000 }).toBe('rgb(255, 255, 0)')
})

test('keeping passwords can be switched off, and says what it means', async () => {
  const page = await openConnected()
  await openSettings(page)
  const box = page.getByRole('checkbox', { name: 'Keep passwords in memory to reconnect' })
  expect(await box.isChecked()).toBe(true)
  const describedBy = await box.getAttribute('aria-describedby')
  expect(await page.locator(`[id="${describedBy}"]`).innerText()).toContain('never saved')

  await box.uncheck()

  expect(await calls(page, 'change')).toEqual([['change', { keepPasswords: false }]])
  expect(await box.isChecked()).toBe(false)
})

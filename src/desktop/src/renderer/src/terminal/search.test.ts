import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  expectFocus,
  openAnother,
  openConnected,
  openReady,
  print,
  rows,
  TERMINAL
} from '../../../../test/session'

/** New output is searched at most once a second, so a new count can take longer than most waits allow. */
const nextSearch = { timeout: 4000 }

function count(page: Page): Promise<string> {
  return page.getByRole('search').getByRole('status').innerText()
}

/** Opens the search and types a text in it. */
async function search(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Control+Shift+F')
  await expectFocus(page, 'Search for')
  await page.keyboard.type(text)
}

/** Lines with a name for every tenth, more than fit on the screen. */
async function printLines(page: Page): Promise<void> {
  const lines = Array.from({ length: 200 }, (_, index) =>
    index % 10 === 0 ? `Error ${index}\r\n` : `line ${index}\r\n`
  )
  await print(page, lines.join(''), 'session-1')
  await expect.poll(async () => (await rows(page)).at(-1)).toBe('line 199')
}

/** The rows that a match is marked on, and those of the current one, which has a line around it. */
async function marked(page: Page): Promise<{ all: number; current: number }> {
  const marks = page.locator('.xterm-find-result-decoration').filter({ visible: true })
  return {
    all: await marks.count(),
    current: await marks.evaluateAll(
      (all) => all.filter((mark) => getComputedStyle(mark).outlineStyle === 'solid').length
    )
  }
}

test('Ctrl+Shift+F finds the newest match, and Enter the ones before it', async () => {
  const page = await openConnected()
  await printLines(page)

  await search(page, 'error')
  await expect.poll(() => count(page)).toBe('20 of 20')
  await expect.poll(async () => (await marked(page)).current).toBe(1)
  expect((await marked(page)).all).toBeGreaterThan(1)

  for (let press = 0; press < 19; press++) await page.keyboard.press('Enter')
  await expect.poll(() => count(page)).toBe('1 of 20')
  await expect.poll(() => rows(page)).toContain('Error 0')
  await page.keyboard.press('Shift+Enter')
  await expect.poll(() => count(page)).toBe('2 of 20')

  await page.keyboard.press('Escape')
  await expectFocus(page, TERMINAL)
  expect(await page.getByRole('search').count()).toBe(0)
  await expect.poll(() => marked(page)).toEqual({ all: 0, current: 0 })
  // With something selected, Ctrl+C would copy.
  await page.keyboard.press('Control+C')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', '\x03']])
})

test('the mouse does the same, and a match is never under the search', async () => {
  const page = await openConnected()
  await printLines(page)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expectFocus(page, 'Search for')
  await page.keyboard.type('Error')
  await expect.poll(() => count(page)).toBe('20 of 20')
  const bar = (await page.getByRole('search').boundingBox())!

  for (let current = 19; current >= 10; current--) {
    await page.getByRole('button', { name: 'Previous match' }).click()
    await expect.poll(() => count(page)).toBe(`${current} of 20`)
    const match = page.locator('.xterm-find-result-decoration[style*=outline]')
    await expect
      .poll(async () => (await match.boundingBox())?.y)
      .toBeGreaterThan(bar.y + bar.height)
  }

  await page.getByRole('button', { name: 'Next match' }).click()
  await expect.poll(() => count(page)).toBe('11 of 20')
  await page.getByRole('button', { name: 'Close search' }).click()
  await expectFocus(page, TERMINAL)
})

test('matches the case only when asked', async () => {
  const page = await openConnected()
  await print(page, 'Error error ERROR')

  await search(page, 'error')
  await expect.poll(() => count(page)).toBe('3 of 3')
  await page.getByRole('button', { name: 'Match case' }).click()
  await expect.poll(() => count(page)).toBe('1 of 1')
  await page.getByRole('button', { name: 'Match case' }).click()
  await expect.poll(() => count(page)).toBe('3 of 3')
})

test('says when nothing matches, and nothing without a text', async () => {
  const page = await openConnected()
  await print(page, 'something')

  await search(page, 'x')
  await expect.poll(() => count(page)).toBe('No matches')
  await page.keyboard.press('Backspace')

  await expect.poll(() => count(page)).toBe('')
  expect(await marked(page)).toEqual({ all: 0, current: 0 })
})

test('admits that it does not count every match', async () => {
  const page = await openConnected()
  await print(page, 'x\r\n'.repeat(3000))
  await expect.poll(async () => (await rows(page)).length).toBeGreaterThan(5)

  await search(page, 'x')

  await expect.poll(() => count(page)).toBe('more than 999 matches')
})

test('counts what is printed during the search', async () => {
  const page = await openConnected()
  await print(page, 'match\r\n')
  await search(page, 'match')
  await expect.poll(() => count(page)).toBe('1 of 1')

  await print(page, 'another match\r\n')

  await expect.poll(() => count(page), nextSearch).toMatch(/of 2$/)
  await expectFocus(page, 'Search for')
})

test('searches a session that has ended, and leaves the focus in its terminal', async () => {
  const page = await openConnected()
  await printLines(page)
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('alert').waitFor()

  await search(page, 'Error 1')
  await expect.poll(() => count(page)).toBe('11 of 11')
  await page.keyboard.press('Escape')

  await expectFocus(page, TERMINAL)
})

test('each session has its own search, and one without output has none', async () => {
  const page = await openConnected()
  await print(page, 'one one', 'session-1')
  await search(page, 'one')
  await expect.poll(() => count(page)).toBe('2 of 2')

  await openAnother(page, 'deploy@web-02')
  await print(page, 'one', 'session-2')
  expect(await page.getByRole('search').count()).toBe(0)
  await search(page, 'one')
  await expect.poll(() => count(page)).toBe('1 of 1')

  await page.keyboard.press('Control+Tab')
  await expectFocus(page, 'Search for')
  await expect.poll(() => count(page)).toBe('2 of 2')

  const empty = await openReady()
  await empty.keyboard.press('Control+Shift+F')
  expect(await empty.getByRole('search').count()).toBe(0)
  await expectFocus(empty, 'Address')
})

test('Ctrl+Shift+F goes back to a search that is open', async () => {
  const page = await openConnected()
  await print(page, 'match')
  await search(page, 'match')
  await page.locator('.xterm').click({ position: { x: 20, y: 200 } })
  await expectFocus(page, TERMINAL)

  await page.keyboard.press('Control+Shift+F')
  await expectFocus(page, 'Search for')
  await page.keyboard.type('nothing')

  await expect.poll(() => count(page)).toBe('No matches')
})

test('leaves Ctrl+C and the selection to the user while the search is open', async () => {
  const page = await openConnected()
  await print(page, 'match one\r\n')
  await search(page, 'match')
  await expect.poll(() => count(page)).toBe('1 of 1')
  await page.locator('.xterm').click({ position: { x: 20, y: 200 } })
  await expectFocus(page, TERMINAL)

  await print(page, 'match two\r\n')
  await expect.poll(() => count(page), nextSearch).toBe('1 of 2')
  await page.keyboard.press('Control+C')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', '\x03']])

  const word = (await page.getByText('two').boundingBox())!
  await page.mouse.dblclick(word.x + word.width - 4, word.y + 4)
  const selected = page.locator('.xterm-selection > div').first()
  await expect.poll(() => selected.count()).toBe(1)
  const place = await selected.boundingBox()
  await print(page, 'match three\r\n')
  await expect.poll(() => count(page), nextSearch).toMatch(/of 3$/)
  expect(await selected.boundingBox()).toEqual(place)
})

test('keeps the focus in the search when the session ends', async () => {
  const page = await openConnected()
  await printLines(page)
  await search(page, 'Error 1')

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('alert').waitFor()
  await page.keyboard.type('5')

  await expect.poll(() => count(page)).toBe('1 of 1')
})

test('closes the search when the user reconnects', async () => {
  const page = await openConnected()
  await print(page, 'match')
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('alert').waitFor()
  await search(page, 'match')

  await page.getByRole('button', { name: 'Reconnect' }).click()
  await change(page, { state: 'awaitingPassword', again: false })

  await expectFocus(page, 'Password for deploy@web-01')
  expect(await page.getByRole('search').count()).toBe(0)
})

test('searches the screen of a full-screen program', async () => {
  const page = await openConnected()
  await print(page, 'match\r\n'.repeat(3))
  await print(page, '\x1b[?1049h\x1b[2J\x1b[10;1Hmatch in a program')

  await search(page, 'match')
  await expect.poll(() => count(page)).toBe('1 of 1')

  await print(page, '\x1b[?1049l')
  await expect.poll(() => count(page), nextSearch).toMatch(/of 3$/)
})

test('finds what was printed while another tab showed', async () => {
  const page = await openConnected()
  await print(page, 'match\r\n', 'session-1')
  await search(page, 'match')
  await expect.poll(() => count(page)).toBe('1 of 1')
  await openAnother(page, 'deploy@web-02')
  await print(page, 'match\r\n', 'session-1')

  await page.keyboard.press('Control+Tab')

  await expect.poll(() => count(page), nextSearch).toMatch(/of 2$/)
})

test('searches a very long line without holding up the page', async () => {
  const page = await openConnected()
  await print(page, `start${'abcdefghij'.repeat(30_000)}end`)
  await page.keyboard.press('Control+Shift+F')
  await page.getByLabel('Search for').fill('missing')
  await expect.poll(() => count(page)).toBe('No matches')

  await page.getByLabel('Search for').fill('start')
  await expect.poll(() => count(page)).toBe('1 of 1')
})

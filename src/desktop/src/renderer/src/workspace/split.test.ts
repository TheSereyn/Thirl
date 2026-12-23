import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  expectFocus,
  keyExchange,
  openAnother,
  openConnected,
  openReady,
  print,
  tabs,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The pane at a place in its tab, in the order in which the panes were opened. */
function pane(page: Page, index: number): Locator {
  return page.getByRole('group', { name: /connected$|ended$|needs you$/ }).nth(index)
}

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox()
  if (!found) throw new Error('It does not show')
  return found
}

/** The number of the pane that has the focus. */
function focusedPane(page: Page): Promise<number> {
  return page
    .getByRole('group', { name: /connected$|ended$|needs you$/ })
    .evaluateAll((all) => all.findIndex((one) => one.contains(document.activeElement)))
}

async function textOf(page: Page, index: number): Promise<string> {
  const rows = await pane(page, index).locator('.xterm-rows > div').allInnerTexts()
  return rows.join('\n').replaceAll('\u00a0', ' ').trim()
}

function said(page: Page): Promise<string[]> {
  return page.locator('[role=status][aria-atomic=false] p').allTextContents()
}

/** Splits the pane in use, and connects the new one. Its session gets the next id. */
async function split(page: Page, key: 'D' | 'E'): Promise<void> {
  await page.keyboard.press(`Control+Shift+${key}`)
  await expectFocus(page, 'Address')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connected', keyExchange })
  await expectFocus(page, TERMINAL)
}

function resizesOf(page: Page, id: string): Promise<{ columns: number; rows: number }[]> {
  return calls(page, 'resize').then((all) =>
    all.filter((call) => call[1] === id).map((call) => call[2] as { columns: number; rows: number })
  )
}

test('Ctrl+Shift+D splits to the right, and one key press opens a second session on the host', async () => {
  const page = await openConnected()
  const terminal = await page.locator('.xterm').elementHandle()
  await print(page, 'before', 'session-1')

  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connected', keyExchange }, 'session-2')
  await expect.poll(() => focusedPane(page)).toBe(1)

  expect((await calls(page, 'open')).map((call) => call[1])).toEqual([
    'deploy@web-01',
    'deploy@web-01'
  ])
  const [left, right] = [await box(pane(page, 0)), await box(pane(page, 1))]
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width)
  expect(right.y).toBe(left.y)
  expect(Math.abs(right.width - left.width)).toBeLessThanOrEqual(2)
  await print(page, ' and after', 'session-1')
  await expect.poll(() => textOf(page, 0)).toBe('before and after')
  expect(await terminal?.evaluate((element) => element.isConnected)).toBe(true)
  const sizes = await resizesOf(page, 'session-1')
  const [opened] = await calls(page, 'open')
  expect(sizes.at(-1)!.columns).toBeLessThan((opened![2] as { columns: number }).columns)
  expect(await calls(page, 'write')).toEqual([])
})

test('Ctrl+Shift+E splits below, and a split pane can be split again', async () => {
  const page = await openConnected()
  await split(page, 'D')

  await split(page, 'E')

  const [left, above, below] = [
    await box(pane(page, 0)),
    await box(pane(page, 1)),
    await box(pane(page, 2))
  ]
  expect(below.x).toBe(above.x)
  expect(below.y).toBeGreaterThanOrEqual(above.y + above.height)
  expect(left.height).toBeGreaterThan(above.height + below.height - 1)
})

test('the mouse splits and closes the pane that it points at', async () => {
  const page = await openConnected()
  await split(page, 'D')

  await pane(page, 0).getByRole('button', { name: 'Split below' }).click()
  await expectFocus(page, 'Address')
  const [first, added] = [await box(pane(page, 0)), await box(pane(page, 2))]
  expect(added.x).toBe(first.x)
  expect(added.y).toBeGreaterThan(first.y)

  await pane(page, 2).getByRole('button', { name: 'Close pane' }).click()
  await expect.poll(() => page.getByRole('group', { name: /connected$/ }).count()).toBe(2)
  await expect.poll(() => focusedPane(page)).toBe(0)

  await pane(page, 1).getByRole('button', { name: 'Split right' }).click()
  await expect.poll(() => focusedPane(page)).toBe(2)
})

test('Ctrl+Shift with an arrow moves to the pane on that side', async () => {
  const page = await openConnected()
  await split(page, 'D')
  await split(page, 'E')
  const visited: number[] = []

  for (const key of ['Left', 'Right', 'Down', 'Up', 'Up', 'Left', 'Left']) {
    await page.keyboard.press(`Control+Shift+Arrow${key}`)
    visited.push(await focusedPane(page))
  }

  // Up from the lower left finds nothing, so it stays.
  expect(visited).toEqual([0, 1, 2, 1, 1, 0, 0])
  await page.keyboard.type('x')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'x']])
})

test('Ctrl+Shift with an arrow is for the host while a tab has one pane', async () => {
  const page = await openConnected()

  await page.keyboard.press('Control+Shift+ArrowLeft')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', '\x1b[1;6D']])
})

test('a click in another pane, or Tab into it, moves the user there', async () => {
  const page = await openConnected()
  await split(page, 'D')

  await pane(page, 0).locator('.xterm').click()
  await page.keyboard.type('one')
  await expect.poll(() => calls(page, 'write').then((all) => all.length)).toBe(3)
  expect((await calls(page, 'write')).every((call) => call[1] === 'session-1')).toBe(true)
  await page.getByRole('tab', { name: 'deploy@web-01, connected, 2 panes' }).waitFor()

  const splitRight = pane(page, 1).getByRole('button', { name: 'Split right' })
  await splitRight.focus()
  expect(await splitRight.evaluate((button) => button === document.activeElement)).toBe(true)
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await expect.poll(() => focusedPane(page)).toBe(0)
})

test('the pane in use has a line around it, and a single pane needs none', async () => {
  const page = await openConnected()
  const line = (index: number): Promise<string> =>
    pane(page, index).evaluate((one) => getComputedStyle(one).outlineStyle)
  expect(await line(0)).toBe('none')

  await split(page, 'D')

  expect([await line(0), await line(1)]).toEqual(['none', 'solid'])
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await expect.poll(async () => [await line(0), await line(1)]).toEqual(['solid', 'none'])
})

test('the divider moves with the arrows, and tells the hosts their new sizes', async () => {
  const page = await openConnected()
  await split(page, 'D')
  const divider = page.getByRole('separator')
  const before = (await box(pane(page, 0))).width
  const [one, two] = [await resizesOf(page, 'session-1'), await resizesOf(page, 'session-2')]

  await divider.focus()
  for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowRight')

  await expect.poll(async () => (await box(pane(page, 0))).width).toBeGreaterThan(before + 50)
  expect(await divider.getAttribute('aria-valuenow')).toBe('60')
  await expect
    .poll(async () => (await resizesOf(page, 'session-1')).at(-1)!.columns)
    .toBeGreaterThan(one.at(-1)!.columns)
  await expect
    .poll(async () => (await resizesOf(page, 'session-2')).at(-1)!.columns)
    .toBeLessThan(two.at(-1)?.columns ?? 1000)

  // Only the arrows along which it can move, and never so far that a pane is gone.
  await page.keyboard.press('ArrowUp')
  expect(await divider.getAttribute('aria-valuenow')).toBe('60')
  await page.keyboard.press('Home')
  expect(await divider.getAttribute('aria-valuenow')).toBe('10')
  expect((await box(pane(page, 0))).width).toBeGreaterThan(50)
})

test('the mouse drags a divider, also inside a split, and the keys stay where they were', async () => {
  const page = await openConnected()
  await split(page, 'D')
  await split(page, 'E')
  const divider = page.getByRole('separator').and(page.locator('[aria-orientation=horizontal]'))
  const handle = await box(divider)
  const [upper, lower] = [await box(pane(page, 1)), await box(pane(page, 2))]

  await page.mouse.move(handle.x + 100, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + 100, handle.y - 100, { steps: 5 })
  await page.mouse.up()
  await page.mouse.move(handle.x + 100, handle.y - 200)

  const [above, below] = [await box(pane(page, 1)), await box(pane(page, 2))]
  expect(upper.height - above.height).toBeGreaterThan(90)
  expect(upper.height - above.height).toBeLessThan(120)
  expect(above.height + below.height).toBeCloseTo(upper.height + lower.height, 0)
  await page.keyboard.type('x')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-3', 'x']])
})

test('Ctrl+Shift+W closes the pane in use, and gives its space to the neighbour', async () => {
  const page = await openConnected()
  const whole = await box(pane(page, 0))
  await print(page, 'still here', 'session-1')
  const terminal = await page.locator('.xterm').elementHandle()
  await split(page, 'D')

  await page.keyboard.press('Control+Shift+W')
  const question = page.getByRole('alertdialog', { name: 'End the session with deploy@web-01?' })
  await question.waitFor()
  await question.getByRole('button', { name: 'End the session and close' }).click()

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-2']])
  await expect.poll(() => tabs(page)).toEqual(['deploy@web-01, connected'])
  expect(await box(pane(page, 0))).toEqual(whole)
  expect(await textOf(page, 0)).toBe('still here')
  expect(await terminal?.evaluate((element) => element.isConnected)).toBe(true)
  await expectFocus(page, TERMINAL)
})

test('a tab names the pane in use and counts its panes', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await page.keyboard.type('root@db-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'awaitingPassword', again: false })

  await expect.poll(() => tabs(page)).toEqual(['root@db-01, needs you, 2 panes'])
  expect(await page.getByRole('tab').innerText()).toMatch(/root@db-01\s*2/)
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await expect.poll(() => tabs(page)).toEqual(['deploy@web-01, connected, 2 panes'])
})

test('closing a whole tab asks once about all of its sessions', async () => {
  const page = await openConnected()
  await split(page, 'D')
  await page.keyboard.press('Control+Shift+E')
  await expectFocus(page, 'Address')

  await page.getByTitle('Close deploy@web-01').click()
  const question = page.getByRole('alertdialog', { name: 'End the 2 sessions in this tab?' })
  await question.waitFor()
  await page.keyboard.press('Escape')
  await expect.poll(() => question.count()).toBe(0)
  expect(await tabs(page)).toHaveLength(1)

  await page.getByTitle('Close deploy@web-01').click()
  await question.getByRole('button', { name: 'End 2 sessions and close the tab' }).click()

  await expect.poll(() => tabs(page)).toEqual(['New tab, not connected'])
  expect((await calls(page, 'close')).toSorted()).toEqual([
    ['close', 'session-1'],
    ['close', 'session-2']
  ])
})

test('the question about a whole tab follows the sessions that end by themselves', async () => {
  const page = await openConnected()
  await split(page, 'D')
  const ended: SessionStatus = { state: 'ended', reason: 'closedByHost', signInMethods: [] }
  await page.getByTitle('Close deploy@web-01').click()
  await page.getByRole('alertdialog', { name: 'End the 2 sessions in this tab?' }).waitFor()

  await change(page, ended, 'session-2')
  const question = page.getByRole('alertdialog', { name: 'End the session with deploy@web-01?' })
  await question.waitFor()
  // The user was answering it, so the keys follow it.
  await expect.poll(() => focusedPane(page)).toBe(0)
  await change(page, ended, 'session-1')

  await expect.poll(() => page.getByRole('alertdialog').count()).toBe(0)
  expect(await tabs(page)).toHaveLength(1)
})

test('a prompt in one pane never takes the focus from another', async () => {
  const page = await openConnected()
  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await expectFocus(page, TERMINAL)

  await change(page, { state: 'awaitingPassword', again: false }, 'session-2')
  await page.getByLabel('Password for deploy@web-01').waitFor()
  await page.keyboard.type('ls')

  await expect.poll(() => calls(page, 'write').then((all) => all.length)).toBe(2)
  await expect.poll(() => said(page)).toContain('deploy@web-01 needs you.')
  await page.keyboard.press('Control+Shift+ArrowRight')
  await expectFocus(page, 'Password for deploy@web-01')
})

test('a screen reader hears the pane that the user moves to, and only its output', async () => {
  const page = await openConnected()
  await split(page, 'D')
  await expect.poll(() => said(page)).toContain('deploy@web-01, not connected. Pane 2 of 2.')

  await page.keyboard.press('Control+Shift+ArrowLeft')
  await expect
    .poll(async () => (await said(page)).at(-1))
    .toBe('deploy@web-01, connected. Pane 1 of 2.')
  await page.getByRole('button', { name: 'Screen reader mode' }).click()
  await expect.poll(() => page.locator('.xterm-accessibility').count()).toBe(1)
  await openAnother(page, 'deploy@web-02')
  await page.keyboard.press('Control+Tab')
  await expect
    .poll(async () => (await said(page)).at(-1))
    .toBe('deploy@web-01, connected, 2 panes. Tab 1 of 2.')
})

test('Tab reaches the dividers from the tabs, before a terminal takes it', async () => {
  const page = await openReady()
  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')

  await page.keyboard.press('Control+F6')
  await page.getByRole('tab').focus()
  for (let press = 0; press < 4; press++) await page.keyboard.press('Tab')

  expect(await page.locator(':focus').getAttribute('role')).toBe('separator')
})

test('a full terminal keeps its oldest line when a split makes it narrow, and when it is wide again', async () => {
  const page = await openConnected()
  await page.evaluate(() => {
    const line = (number: number): string => `${`row ${number} `.padEnd(100, 'x')}\r\n`
    let output = ''
    for (let number = 1; number <= 9_000; number++) output += line(number)
    window.fake.print(output)
  })
  await expect.poll(() => textOf(page, 0)).toContain('row 9000 ')
  const toTop = async (): Promise<void> => {
    const { x, y, height } = await box(pane(page, 0).locator('.scrollbar.vertical .slider'))
    await page.mouse.move(x + 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + 2, 0)
    await page.mouse.up()
  }

  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  await pane(page, 0).locator('.xterm').hover()
  await toTop()
  await expect.poll(() => textOf(page, 0)).toMatch(/^row 1 x/)

  await page.keyboard.press('Control+Shift+W')
  await expect.poll(() => tabs(page)).toEqual(['deploy@web-01, connected'])
  await toTop()
  await expect.poll(() => textOf(page, 0)).toMatch(/^row 1 x+\s+row 2 /)
})

test('a click on the bar of the pane in use leaves the keys in it', async () => {
  const page = await openConnected()

  await page.getByText('Connected to deploy@web-01').first().click()
  await page.keyboard.type('x')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'x']])
})

test('only the main button of the mouse drags a divider', async () => {
  const page = await openConnected()
  await split(page, 'D')
  const divider = page.getByRole('separator')
  const { x, y } = await box(divider)

  await page.mouse.move(x + 4, y + 100)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x - 200, y + 100)
  await page.mouse.up({ button: 'middle' })
  expect(await divider.getAttribute('aria-valuenow')).toBe('50')

  // A tab that goes away in the middle of a drag keeps its sizes.
  await page.mouse.move(x + 4, y + 100)
  await page.mouse.down()
  await page.keyboard.press('Control+Shift+T')
  await page.mouse.move(x - 200, y + 100)
  await page.mouse.up()
  await page.keyboard.press('Control+Tab')
  expect(await divider.getAttribute('aria-valuenow')).toBe('50')
})

test('after a split, the wheel goes on from the lines that show', async () => {
  const page = await openConnected()
  await page.evaluate(() => {
    let output = ''
    for (let number = 1; number <= 1_000; number++) {
      output += `${`row ${number} `.padEnd(100, 'x')}\r\n`
    }
    window.fake.print(output)
  })
  await expect.poll(() => textOf(page, 0)).toContain('row 1000 ')
  // From the first turn on, xterm.js remembers where it is.
  await pane(page, 0).locator('.xterm').hover()
  await page.mouse.wheel(0, -100)
  await expect.poll(() => textOf(page, 0)).not.toContain('row 1000 ')
  await page.mouse.wheel(0, 100)
  await expect.poll(() => textOf(page, 0)).toContain('row 1000 ')
  await page.keyboard.press('Control+Shift+D')
  await expectFocus(page, 'Address')
  const firstRow = async (): Promise<number> =>
    Number(/row (\d+) /.exec(await textOf(page, 0))?.[1])
  const before = await firstRow()

  await pane(page, 0).locator('.xterm').hover()
  await page.mouse.wheel(0, -100)

  await expect.poll(firstRow).toBeLessThan(before)
  expect(await firstRow()).toBeGreaterThan(before - 20)
})

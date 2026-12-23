import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { OpenSshServer } from '../e2e/opensshServer'
import { withSession } from './host'
import { percentile, report } from './results'
import { inMegabytes, line, linesOf, measureEcho, measureOutput, run } from './session'

const sessionCount = 100
const columns = 120
/** More than the terminal keeps, so that every one is full. */
const printedLines = 10_200

test('100 sessions leave Thirl quick and within its memory', async () => {
  // Many sessions wait for their password at once.
  await withSession(['LoginGraceTime 0'], async ({ app, page, server, folder }) => {
    await setColumns(app, page, folder)
    await openOthers(page, server)
    await fillAll(page, folder)
    await page.waitForTimeout(3000)
    const memory = [memoryOfApp(app)]

    const switches = await measureSwitches(page)
    memory.push(memoryOfApp(app))

    // The flood goes on in one tab while the user types in the next.
    await run(page, `yes $'${line}'`)
    await page.keyboard.press('Control+Tab')
    const echo = await measureEcho(page)
    memory.push(memoryOfApp(app))
    await page.keyboard.press('Control+Shift+Tab')
    await page.waitForTimeout(500)
    expect(await isDrawing(page), 'The flood has to go on until here').toBe(true)
    await page.keyboard.press('Control+c')
    await page.waitForTimeout(2000)

    // Not often, because reading it holds the app up a little.
    const sampling = setInterval(() => memory.push(memoryOfApp(app)), 10_000)
    const rate = await measureOutput(page, folder).finally(() => clearInterval(sampling))
    memory.push(memoryOfApp(app))

    await report(page, [
      {
        name: 'From a key press until xterm.js draws its echo, 95% of key presses, while another session floods',
        value: percentile(echo, 95),
        atMost: 50,
        unit: 'ms',
        detail: `median ${percentile(echo, 50).toFixed(1)}, worst ${percentile(echo, 100).toFixed(1)}, ${echo.length} keys`
      },
      {
        name: 'Sustained output of one session, 1 GB handled by the terminal',
        value: rate,
        atLeast: 10,
        unit: 'MB/s',
        detail: `with ${sessionCount - 1} idle sessions`
      },
      {
        name: 'From Ctrl+Tab until the other tab is on screen, worst',
        value: percentile(switches, 100),
        atMost: 100,
        unit: 'ms',
        detail: `median ${percentile(switches, 50).toFixed(1)}, 95% within ${percentile(switches, 95).toFixed(1)}, ${switches.length} times`
      },
      {
        name: `Memory of the whole app, each session with a full scrollback at ${columns} columns, highest of ${memory.length} samples`,
        value: Math.max(...memory),
        atMost: 3000,
        unit: 'MB',
        detail: `${memory[0].toFixed(0)} once all were full, and up to that during floods`
      }
    ])
  })
})

/** Makes the window as wide as the terminal needs for the columns. */
async function setColumns(app: ElectronApplication, page: Page, folder: string): Promise<void> {
  const file = join(folder, 'columns')
  let wide = 0
  for (let width = 1100, count = 1; wide !== columns; count++) {
    expect(count, 'The window cannot be made wide enough').toBeLessThan(10)
    await app.evaluate(({ BrowserWindow }, width) => {
      BrowserWindow.getAllWindows()[0].setContentSize(width, 700)
    }, width)
    await run(page, `stty size >>${file}`)
    await expect.poll(() => linesOf(file).length).toBe(count)
    wide = Number(linesOf(file)[count - 1].split(' ')[1])
    width += Math.round((columns - wide) * 8.4)
  }
}

/** Opens the other tabs, and signs in to each. All of them wait for a password for a while. */
async function openOthers(page: Page, server: OpenSshServer): Promise<void> {
  for (let i = 1; i < sessionCount; i++) {
    await page.keyboard.press('Control+Shift+T')
    await expect(page.getByLabel('Address')).toBeFocused()
    await page.keyboard.insertText(server.address)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.press('Control+Tab')
  for (let i = 1; i < sessionCount; i++) {
    await page.keyboard.press('Control+Tab')
    await page.locator('input[type=password]:focus').waitFor()
    await page.keyboard.insertText(server.password)
    await page.keyboard.press('Enter')
  }
}

/** Prints lines as wide as the terminal in every tab, until each has dropped its first ones. */
async function fillAll(page: Page, folder: string): Promise<void> {
  const full = join(folder, 'full')
  for (let i = 0; i < sessionCount; i++) {
    await page.keyboard.press('Control+Tab')
    await page.locator('.xterm-helper-textarea:focus').waitFor()
    await page.keyboard.insertText(
      `stty -echo; yes $(printf '%0${columns - 1}d' 7) | head -n ${printedLines}; printf '\\e[6n'; read -rsd R; echo full >>${full}; stty echo`
    )
    await page.keyboard.press('Enter')
  }
  await expect.poll(() => linesOf(full).length, { timeout: 60_000 }).toBe(sessionCount)
}

/** Whether the terminal that shows changes, while nobody types in it. */
async function isDrawing(page: Page): Promise<boolean> {
  const count = (): Promise<number> => page.evaluate(() => window.probe.drawings)
  const before = await count()
  await page.waitForTimeout(500)
  return (await count()) > before
}

/** Goes once through every tab, so that each one is shown again after others were. */
async function measureSwitches(page: Page): Promise<number[]> {
  await page.evaluate(() => (window.probe.switches = []))
  for (let i = 0; i < sessionCount; i++) {
    await page.keyboard.press('Control+Tab')
    await page.waitForTimeout(150 + ((i * 7) % 17))
  }
  const switches = await page.evaluate(() => window.probe.switches.splice(0))
  expect(switches.length).toBe(sessionCount)
  return switches
}

/**
 * The memory of all the app's processes, in MB. It counts what processes share only once, as PSS. Their
 * sum of RSS would count Electron's own files again for each one.
 */
function memoryOfApp(app: ElectronApplication): number {
  const parents = new Map<number, number>()
  for (const name of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    const [, parent] = readProcess(Number(name), 'status').match(/^PPid:\t(\d+)/m) ?? []
    parents.set(Number(name), Number(parent))
  }
  const root = app.process().pid
  const isOurs = (pid: number | undefined): boolean =>
    pid !== undefined && (pid === root || isOurs(parents.get(pid)))
  return [...parents.keys()]
    .filter(isOurs)
    .map(
      (pid) =>
        inMegabytes(readProcess(pid, 'smaps_rollup'), 'Pss') ||
        // The engine shows no more than this. It is never less than its PSS.
        inMegabytes(readProcess(pid, 'status'), 'VmRSS') ||
        0
    )
    .reduce((sum, value) => sum + value, 0)
}

/** Empty for a process that ended while we looked. */
function readProcess(pid: number, file: string): string {
  try {
    return readFileSync(`/proc/${pid}/${file}`, 'utf8')
  } catch {
    return ''
  }
}

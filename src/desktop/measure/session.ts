import { expect, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const megabyte = 1e6
const floodSize = 1024 ** 3
/** A line as a build or a log prints it, with colours. */
export const line =
  '\\e[2m2026-12-22T10:15:30Z\\e[0m \\e[32mINFO\\e[0m web-01 GET /api/items/4711 200 in 12 ms'

/** Gives the shell a command, as a paste does. */
export async function run(page: Page, command: string): Promise<void> {
  await page.waitForTimeout(300)
  await page.keyboard.insertText(command)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
}

/**
 * From key presses until their echo is drawn. The session has to be quiet: the host's own part of the
 * delay is then well below a millisecond.
 */
export async function measureEcho(page: Page): Promise<number[]> {
  const type = async (count: number, echoed: boolean): Promise<number[]> => {
    await page.evaluate(() => (window.probe.delays = []))
    for (let i = 0; i < count; i++) {
      await page.keyboard.press(String.fromCharCode(97 + (i % 26)))
      // Uneven, so that key presses do not keep step with the screen.
      await page.waitForTimeout(60 + ((i * 7) % 17))
      // One key at a time, so that a late echo counts for its own key.
      if (echoed) await expect.poll(() => echoCount(page)).toBe(i + 1)
    }
    return page.evaluate(() => window.probe.delays)
  }

  // First without an echo. Nothing may be drawn, or the echo is not what we measure.
  await run(page, 'stty -echo; cat >/dev/null')
  expect(await type(20, false)).toEqual([])
  await page.keyboard.press('Control+c')
  await run(page, 'stty echo; cat >/dev/null')
  const delays = await type(300, true)
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(500)
  return delays
}

function echoCount(page: Page): Promise<number> {
  return page.evaluate(() => window.probe.delays.length)
}

/**
 * Prints 1 GB, and returns the speed in MB/s. At the end the host asks the terminal where its cursor is.
 * The terminal answers once it has handled everything before the question, so the host's clock covers the
 * whole way.
 */
export async function measureOutput(page: Page, folder: string): Promise<number> {
  const times = join(folder, 'times')
  await run(
    page,
    `stty -echo; s=$EPOCHREALTIME; yes $'${line}' | head -c ${floodSize}; printf '\\e[6n'; read -rsd R; echo "$s $EPOCHREALTIME" >${times}; stty echo`
  )
  await expect.poll(() => linesOf(times).length, { timeout: 8 * 60_000 }).toBe(1)
  const [start, end] = linesOf(times)[0].split(' ').map(Number)
  return floodSize / megabyte / (end - start)
}

/** VmRSS is what a process holds now, and VmHWM the most it has held. In MB. */
export function memoryOf(pid: number, field: 'VmRSS' | 'VmHWM'): number {
  return inMegabytes(readFileSync(`/proc/${pid}/status`, 'utf8'), field)
}

/** Reads a field such as `Pss:   12 kB` from a file of /proc. */
export function inMegabytes(text: string, field: string): number {
  const [, kilobytes] = text.match(new RegExp(`^${field}:\\s+(\\d+) kB`, 'm')) ?? []
  return (Number(kilobytes) * 1024) / megabyte
}

export function linesOf(path: string): string[] {
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : []
}

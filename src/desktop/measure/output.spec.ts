import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { enginesOf } from '../e2e/thirl'
import { withSession } from './host'
import { percentile, report } from './results'
import { line, linesOf, measureEcho, measureOutput, memoryOf, run } from './session'

test('a flood of output leaves the terminal responsive and the engine small', async () => {
  await withSession([], async ({ app, page, folder }) => {
    const [engine] = enginesOf(app)
    expect(readFileSync(`/proc/${engine}/cmdline`, 'utf8')).toContain('/Release/')

    // The flood comes first, so that its memory is compared with an engine that has done nothing yet.
    const before = memoryOf(engine, 'VmRSS')
    const rate = await measureOutput(page, folder)
    const growth = memoryOf(engine, 'VmHWM') - before
    const echo = await measureEcho(page)
    const interrupts = await measureInterrupts(page, folder)

    await report(page, [
      {
        name: 'From a key press until xterm.js draws its echo, 95% of key presses',
        value: percentile(echo, 95),
        atMost: 20,
        unit: 'ms',
        detail: `median ${percentile(echo, 50).toFixed(1)}, worst ${percentile(echo, 100).toFixed(1)}, ${echo.length} keys`
      },
      {
        name: 'Sustained output, 1 GB handled by the terminal',
        value: rate,
        atLeast: 10,
        unit: 'MB/s',
        detail: 'from a local host'
      },
      {
        name: 'From Ctrl+C until it reaches the host during a flood, worst',
        value: percentile(interrupts, 100),
        atMost: 100,
        unit: 'ms',
        detail: `median ${percentile(interrupts, 50).toFixed(1)}, ${interrupts.length} presses`
      },
      {
        name: "Growth of the engine's memory during the 1 GB flood, peak",
        value: growth,
        atMost: 100,
        unit: 'MB',
        detail: `from ${before.toFixed(0)} MB when idle`
      }
    ])
  })
})

/** Presses Ctrl+C during a flood. The host notes when each one arrives, on the same clock. */
async function measureInterrupts(page: Page, folder: string): Promise<number[]> {
  const arrivals = join(folder, 'arrivals')
  await page.evaluate(() => (window.probe.interrupts = []))
  await run(
    page,
    `bash -c 'trap "echo \\$EPOCHREALTIME >>${arrivals}" INT; for i in {1..20}; do yes $'"'"'${line}'"'"'; done'`
  )
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(700 + i * 13)
    await page.keyboard.press('Control+c')
  }
  await expect.poll(() => linesOf(arrivals).length, { timeout: 20_000 }).toBe(20)
  const pressed = await page.evaluate(() => window.probe.interrupts)
  await page.waitForTimeout(2000)
  return linesOf(arrivals).map((arrived, i) => Number(arrived) * 1000 - pressed[i])
}

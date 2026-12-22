import { expect, test, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from 'node:fs'
import { cpus, release, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { startOpenSshServer } from '../e2e/opensshServer'
import { enginesOf, launchThirl, signIn } from '../e2e/thirl'

const megabyte = 1e6
const floodSize = 1024 ** 3
/** A line as a build or a log prints it, with colours. */
const line =
  '\\e[2m2026-12-22T10:15:30Z\\e[0m \\e[32mINFO\\e[0m web-01 GET /api/items/4711 200 in 12 ms'

/** What was measured, and its target. */
interface Result {
  name: string
  value: number
  atMost?: number
  atLeast?: number
  unit: string
  detail: string
}

/** When keys were pressed, and when the terminal next drew something. Lives in the page. */
interface Probe {
  pressedAt: number | undefined
  /** From each key press to the drawing that followed it, in milliseconds. */
  delays: number[]
  /** When Ctrl+C was pressed, in milliseconds since 1970. */
  interrupts: number[]
}
declare global {
  interface Window {
    probe: Probe
  }
}

test('a flood of output leaves the terminal responsive and the engine small', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'thirl-measure-'))
  // The account on the host writes its times here.
  chmodSync(folder, 0o777)
  const server = await startOpenSshServer('--option', 'SetEnv LANG=C.UTF-8')
  const app = await launchThirl()
  try {
    const page = await app.firstWindow()
    await page.addInitScript(installProbe)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    const [engine] = enginesOf(app)
    expect(readlinkSync(`/proc/${engine}/exe`)).toContain('/Release/')

    await page.keyboard.type(server.address)
    await signIn(page, server.password)
    await expect(page.getByRole('button', { name: 'End session' })).toBeVisible()

    // The flood comes first, so that its memory is compared with an engine that has done nothing yet.
    const flood = await measureFlood(page, folder, engine)
    const echo = await measureEcho(page)
    const interrupts = await measureInterrupts(page, folder)

    const results: Result[] = [
      {
        name: 'From a key press until xterm.js draws its echo, 95% of key presses',
        value: percentile(echo, 95),
        atMost: 20,
        unit: 'ms',
        detail: `median ${percentile(echo, 50).toFixed(1)}, worst ${percentile(echo, 100).toFixed(1)}, ${echo.length} keys`
      },
      {
        name: 'Sustained output, 1 GB handled by the terminal',
        value: flood.rate,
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
        value: flood.growth,
        atMost: 100,
        unit: 'MB',
        detail: `from ${flood.before.toFixed(0)} MB when idle`
      }
    ]
    const drawnBy = (await page.locator('.xterm-rows').count())
      ? 'elements, because there is no graphics card'
      : 'WebGL'
    console.log(tableOf(results))
    console.log(
      `Processor: ${cpus()[0].model}, ${cpus().length} threads. Memory: ${(totalmem() / 1024 ** 3).toFixed(0)} GB.\n` +
        `System: Linux ${release()}. Drawn with ${drawnBy}.\n`
    )
    expect(results.filter((result) => !isMet(result)).map(({ name }) => name)).toEqual([])
  } finally {
    await app.close()
    await server.stop()
    rmSync(folder, { recursive: true })
  }
})

function isMet({ value, atMost = Infinity, atLeast = -Infinity }: Result): boolean {
  return value < atMost && value >= atLeast
}

function tableOf(results: Result[]): string {
  const rows = results.map((result) => {
    const { name, value, atMost, atLeast, unit, detail } = result
    const target = atMost ? `under ${atMost} ${unit}` : `at least ${atLeast} ${unit}`
    return `| ${name} | ${target} | ${value.toFixed(1)} ${unit} (${detail}) | ${isMet(result) ? 'yes' : '**no**'} |`
  })
  return ['', '| Measurement | Target | Result | Met |', '|---|---|---|---|', ...rows, ''].join(
    '\n'
  )
}

/** Runs in the page before the interface does. Notices keys, and what xterm.js draws. */
function installProbe(): void {
  const probe: Probe = { pressedAt: undefined, delays: [], interrupts: [] }
  window.probe = probe
  addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey && event.key === 'c') {
        probe.interrupts.push(performance.timeOrigin + event.timeStamp)
      } else if (event.key.length === 1) {
        probe.pressedAt = event.timeStamp
      }
    },
    { capture: true }
  )
  const onDrawn = (): void => {
    if (probe.pressedAt === undefined) return
    probe.delays.push(performance.now() - probe.pressedAt)
    probe.pressedAt = undefined
  }
  // With a graphics card.
  const draw = WebGL2RenderingContext.prototype.drawElementsInstanced
  WebGL2RenderingContext.prototype.drawElementsInstanced = function (...values) {
    draw.apply(this, values)
    onDrawn()
  }
  // Without one.
  addEventListener('DOMContentLoaded', () => {
    new MutationObserver((changes) => {
      const inRows = ({ target }: MutationRecord): boolean =>
        target instanceof Element && target.closest('.xterm-rows') !== null
      if (changes.some(inRows)) onDrawn()
    }).observe(document.body, { childList: true, subtree: true })
  })
}

/** Types on an idle session, where the host's own part of the delay is well below a millisecond. */
async function measureEcho(page: Page): Promise<number[]> {
  const type = async (count: number): Promise<number[]> => {
    await page.evaluate(() => (window.probe.delays = []))
    for (let i = 0; i < count; i++) {
      await page.keyboard.press(String.fromCharCode(97 + (i % 26)))
      // Uneven, so that key presses do not keep step with the screen.
      await page.waitForTimeout(60 + ((i * 7) % 17))
    }
    return page.evaluate(() => window.probe.delays)
  }

  // First without an echo. Nothing may be drawn, or the echo is not what we measure.
  await run(page, 'stty -echo; cat >/dev/null')
  expect(await type(20)).toEqual([])
  await page.keyboard.press('Control+c')
  await run(page, 'stty echo; cat >/dev/null')
  const delays = await type(300)
  expect(delays.length).toBe(300)
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(500)
  return delays
}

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

/**
 * Prints 1 GB. At the end the host asks the terminal where its cursor is. The terminal answers once it
 * has handled everything before the question, so the host's clock covers the whole way.
 */
async function measureFlood(
  page: Page,
  folder: string,
  engine: number
): Promise<{ rate: number; before: number; growth: number }> {
  const times = join(folder, 'times')
  const before = memoryOf(engine, 'VmRSS')
  await run(
    page,
    `stty -echo; s=$EPOCHREALTIME; yes $'${line}' | head -c ${floodSize}; printf '\\e[6n'; read -rsd R; echo "$s $EPOCHREALTIME" >${times}; stty echo`
  )
  await expect.poll(() => linesOf(times).length, { timeout: 8 * 60_000 }).toBe(1)
  const [start, end] = linesOf(times)[0].split(' ').map(Number)
  const growth = memoryOf(engine, 'VmHWM') - before
  return { rate: floodSize / megabyte / (end - start), before, growth }
}

/** Gives the shell a command, as a paste does. */
async function run(page: Page, command: string): Promise<void> {
  await page.waitForTimeout(300)
  await page.keyboard.insertText(command)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
}

/** VmRSS is what a process holds now, and VmHWM the most it has held. In MB. */
function memoryOf(pid: number, field: 'VmRSS' | 'VmHWM'): number {
  const [, kilobytes] =
    readFileSync(`/proc/${pid}/status`, 'utf8').match(new RegExp(`${field}:\\s+(\\d+) kB`)) ?? []
  return (Number(kilobytes) * 1024) / megabyte
}

function linesOf(path: string): string[] {
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : []
}

function percentile(values: number[], percent: number): number {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil((sorted.length * percent) / 100) - 1)]
}

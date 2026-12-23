import { cpus, release, totalmem } from 'node:os'
import { expect, type Page } from '@playwright/test'

/** What was measured, and its target. */
export interface Result {
  name: string
  value: number
  atMost?: number
  atLeast?: number
  unit: string
  detail: string
}

/** Prints the results and the machine they came from. Fails when a target is missed. */
export async function report(page: Page, results: Result[]): Promise<void> {
  const drawnBy = (await page.locator('.xterm-rows').filter({ visible: true }).count())
    ? 'elements, because there is no graphics card'
    : 'WebGL'
  console.log(tableOf(results))
  console.log(
    `Processor: ${cpus()[0].model}, ${cpus().length} threads. Memory: ${(totalmem() / 1024 ** 3).toFixed(0)} GB.\n` +
      `System: Linux ${release()}. Drawn with ${drawnBy}.\n`
  )
  expect(results.filter((result) => !isMet(result)).map(({ name }) => name)).toEqual([])
}

export function percentile(values: number[], percent: number): number {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil((sorted.length * percent) / 100) - 1)]
}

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

import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'

/** Starts the built app. */
export function launchThirl(): Promise<ElectronApplication> {
  return electron.launch({
    // A folder of its own, so that a test starts without trusted hosts.
    args: ['.', `--user-data-dir=${test.info().outputPath('user-data')}`],
    // Playwright turns Chromium's sandbox off by default. Users run with it on.
    chromiumSandbox: process.env['ELECTRON_DISABLE_SANDBOX'] !== '1'
  })
}

/** The app's page, drawing its terminal with elements that a test can read, and not with WebGL. */
export async function readablePage(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow()
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.reload()
  return page
}

/** Sends the address, trusts the key and answers with a password. */
export async function signIn(page: Page, password: string): Promise<void> {
  await acceptKey(page)
  await answerPassword(page, password)
}

/** Sends the address, and trusts the key. */
export async function acceptKey(page: Page): Promise<void> {
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('SHA256:')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
}

export async function answerPassword(page: Page, password: string): Promise<void> {
  await expect(page.getByLabel(/^Password/)).toBeFocused()
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
}

/** The engine processes that an app started. Reads /proc, so it works on Linux only. */
export function enginesOf(app: ElectronApplication): number[] {
  const parent = app.process().pid
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        const status = readFileSync(`/proc/${pid}/status`, 'utf8')
        return status.includes('Name:\tThirl.Engine') && status.includes(`PPid:\t${parent}\n`)
      } catch {
        return false // It ended while we looked.
      }
    })
    .map(Number)
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The TCP and UDP sockets that a process holds. Reads /proc, so it works on Linux only. */
export function networkSocketsOf(pid: number): string[] {
  const inodes = new Set(
    ['tcp', 'tcp6', 'udp', 'udp6'].flatMap((protocol) =>
      readFileSync(`/proc/${pid}/net/${protocol}`, 'utf8')
        .trim()
        .split('\n')
        .slice(1)
        .map((line) => `socket:[${line.trim().split(/\s+/)[9]}]`)
    )
  )
  return readdirSync(`/proc/${pid}/fd`)
    .map((fd) => readlinkSync(`/proc/${pid}/fd/${fd}`))
    .filter((target) => inodes.has(target))
}

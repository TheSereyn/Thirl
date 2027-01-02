import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'

/** @param env Its environment, when that is not the one of the test. */
export function launchThirl(env?: NodeJS.ProcessEnv): Promise<ElectronApplication> {
  return electron.launch({
    ...(env && { env: definedOnly(env) }),
    // A folder of its own, so that a test starts without trusted hosts.
    args: ['.', `--user-data-dir=${test.info().outputPath('user-data')}`],
    // Playwright turns Chromium's sandbox off by default. Users run with it on.
    chromiumSandbox: process.env['ELECTRON_DISABLE_SANDBOX'] !== '1'
  })
}

function definedOnly(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))
  )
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

/**
 * The ports that the user's programs have open and that no program in sight holds: TCP ports that listen, and
 * UDP ports. The engine keeps others out of its own part of /proc, so only its ports are out of sight. Linux only.
 */
export function hiddenPorts(): string[] {
  const before = openPorts()
  const inSight = new Set(
    readdirSync('/proc')
      .filter((name) => /^\d+$/.test(name))
      .flatMap(filesOf)
  )
  // Other tests start and stop programs in the meantime. What was there all along has an owner that was there too.
  const after = openPorts()
  return [...before]
    .filter(([socket]) => after.has(socket) && !inSight.has(socket))
    .map(([, port]) => port)
}

/** The ports that the user's programs have open, by the name of their socket. */
function openPorts(): Map<string, string> {
  const listening = '0A'
  return new Map(
    ['tcp', 'tcp6', 'udp', 'udp6'].flatMap((protocol) =>
      readFileSync(`/proc/net/${protocol}`, 'utf8')
        .trim()
        .split('\n')
        .slice(1)
        .map((line) => line.trim().split(/\s+/))
        .filter(([, , , state]) => protocol.startsWith('udp') || state === listening)
        .filter((fields) => Number(fields[7]) === process.getuid?.())
        .map((fields): [string, string] => [`socket:[${fields[9]}]`, `${protocol} ${fields[1]}`])
    )
  )
}

/** Empty for a process that ended while we looked, or that keeps us out. */
function filesOf(pid: string): string[] {
  try {
    return readdirSync(`/proc/${pid}/fd`).flatMap((fd) => linkOf(`/proc/${pid}/fd/${fd}`))
  } catch {
    return []
  }
}

/** Empty for a file that was closed while we looked. The process still holds its others. */
function linkOf(path: string): string[] {
  try {
    return [readlinkSync(path)]
  } catch {
    return []
  }
}

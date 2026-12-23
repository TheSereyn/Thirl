import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'

/** Starts the built app. */
export function launchThirl(): Promise<ElectronApplication> {
  return electron.launch({
    args: ['.'],
    // Playwright turns Chromium's sandbox off by default. Users run with it on.
    chromiumSandbox: process.env['ELECTRON_DISABLE_SANDBOX'] !== '1'
  })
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

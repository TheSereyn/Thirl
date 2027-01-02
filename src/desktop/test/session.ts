import type { Page } from '@playwright/test'
import { expect } from 'vitest'
import type { SessionStatus } from '../src/shared/session'
import type { Fake } from './fakeApi'
import { openInterface } from './interface'

/** The name of the terminal in the tab in use. */
export const TERMINAL = 'Terminal. Press Ctrl+F6 to leave it.'

export const hostKey = {
  type: 'ssh-ed25519',
  fingerprint: 'SHA256:abcdefghijklmnopqrstuvwxyz0123456789'
}

export const connected: SessionStatus = {
  state: 'connected',
  protection: {
    kind: 'encrypted',
    keyExchange: { name: 'mlkem768x25519-sha256', isPostQuantum: true },
    olderAlgorithms: []
  },
  canBreak: false
}

export const connectedByTelnet: SessionStatus = {
  state: 'connected',
  protection: { kind: 'notEncrypted' },
  canBreak: true
}

/** Without an id, the session that was opened last changes. */
export function change(page: Page, status: SessionStatus, id?: string): Promise<void> {
  return page.evaluate(([status, id]) => window.fake.changeSession(status, id), [
    status,
    id
  ] as const)
}

export function calls(page: Page, name: string): Promise<unknown[][]> {
  return page.evaluate((name) => window.fake.calls.filter((call) => call[0] === name), name)
}

/** What the terminal shows. The tests run without WebGL, so xterm.js draws with elements. */
export async function screen(page: Page): Promise<string> {
  return (await rows(page)).join('\n')
}

/** Opens the interface and waits until it can connect. */
export async function openReady(prepare?: (fake: Fake) => void): Promise<Page> {
  const page = await openInterface(prepare)
  await page.getByText('Ready to connect').waitFor()
  return page
}

export async function expectFocus(page: Page, label: string): Promise<void> {
  await expect
    .poll(() =>
      page
        .getByLabel(label)
        .evaluateAll((all) => all.includes(document.activeElement as HTMLElement))
    )
    .toBe(true)
}

export async function connect(page: Page): Promise<void> {
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connecting' })
  await change(page, { state: 'awaitingHostKey', hostKey })
}

/** Opens the interface with a session that has a shell. */
export async function openConnected(): Promise<Page> {
  const page = await openReady()
  await connect(page)
  await change(page, connected)
  // The keys before that would go nowhere.
  await expect
    .poll(() =>
      page.locator('.xterm-helper-textarea').evaluate((box) => box === document.activeElement)
    )
    .toBe(true)
  return page
}

/** The rows that hold something, of the terminal that shows. */
export async function rows(page: Page): Promise<string[]> {
  const texts = await page.locator('.xterm-rows > div').filter({ visible: true }).allInnerTexts()
  return texts.map((text) => text.replaceAll('\u00a0', ' ').trimEnd()).filter(Boolean)
}

/** The tabs, by the name that a screen reader gives them. */
export function tabs(page: Page): Promise<(string | null)[]> {
  return page.getByRole('tab').evaluateAll((all) => all.map((tab) => tab.ariaLabel))
}

/** Opens another tab, with a session that has a shell. Its id is session-2 for the second one, and so on. */
export async function openAnother(page: Page, address: string): Promise<void> {
  await page.keyboard.press('Control+Shift+T')
  await expectFocus(page, 'Address')
  await page.keyboard.type(address)
  await page.keyboard.press('Enter')
  await change(page, connected)
  await expectFocus(page, TERMINAL)
}

/** Lets a host print. Without an id, it is that of the session that was opened last. */
export function print(page: Page, output: string, id?: string): Promise<void> {
  return page.evaluate(([output, id]) => window.fake.print(output, id), [output, id] as const)
}

/** What a screen reader was told lately. */
export function said(page: Page): Promise<string[]> {
  return page.locator('[role=status][aria-atomic=false] p').allTextContents()
}

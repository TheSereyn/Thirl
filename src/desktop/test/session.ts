import type { Page } from '@playwright/test'
import { expect } from 'vitest'
import type { SessionStatus } from '../src/shared/session'
import type { Fake } from './fakeApi'
import { openInterface } from './interface'

export const hostKey = {
  type: 'ssh-ed25519',
  fingerprint: 'SHA256:abcdefghijklmnopqrstuvwxyz0123456789'
}

export const keyExchange = { name: 'mlkem768x25519-sha256', isPostQuantum: true }

export function change(page: Page, status: SessionStatus): Promise<void> {
  return page.evaluate((status) => window.fake.changeSession(status), status)
}

export function calls(page: Page, name: string): Promise<unknown[][]> {
  return page.evaluate((name) => window.fake.calls.filter((call) => call[0] === name), name)
}

/** What the terminal shows. The tests run without WebGL, so xterm.js draws with elements. */
export function screen(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector('.xterm-rows')?.textContent ?? '')
}

/** Opens the interface and waits until it can connect. */
export async function openReady(prepare?: (fake: Fake) => void): Promise<Page> {
  const page = await openInterface(prepare)
  await page.getByText('Ready to connect').waitFor()
  return page
}

export async function expectFocus(page: Page, label: string): Promise<void> {
  await expect
    .poll(() => page.getByLabel(label).evaluate((box) => box === document.activeElement))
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
  await change(page, { state: 'connected', keyExchange })
  // The keys before that would go nowhere.
  await expect
    .poll(() =>
      page.locator('.xterm-helper-textarea').evaluate((box) => box === document.activeElement)
    )
    .toBe(true)
  return page
}

/** The rows of the terminal that hold something. */
export async function rows(page: Page): Promise<string[]> {
  const texts = await page.locator('.xterm-rows > div').allInnerTexts()
  return texts.map((text) => text.replaceAll('\u00a0', ' ').trimEnd()).filter(Boolean)
}

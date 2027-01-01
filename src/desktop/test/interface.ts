import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, afterEach, beforeAll, inject } from 'vitest'
import { installFakeApi, type Fake } from './fakeApi'

let browser: Browser
const pages: Page[] = []

beforeAll(async () => {
  browser = await chromium.launch({ args: ['--disable-3d-apis'] })
})
afterEach(async () => {
  await Promise.all(pages.splice(0).map((page) => page.close()))
})
// The first browser that closes on a new Windows machine at GitHub can need more than the usual ten seconds.
afterAll(() => browser.close(), 60_000)

/**
 * Opens the interface in a real browser, with a fake preload API. A real browser gives the tests
 * real focus, keys and accessible names.
 *
 * @param preparePage What the test does to the page before it loads.
 */
export async function openInterface(
  prepare?: (fake: Fake) => void,
  preparePage?: (page: Page) => Promise<unknown>
): Promise<Page> {
  const page = await browser.newPage()
  pages.push(page)
  await preparePage?.(page)
  await page.addInitScript(installFakeApi)
  if (prepare) await page.addInitScript(`(${prepare.toString()})(window.fake)`)
  // Not later, because a test can hold up the fonts.
  await page.goto(inject('pageUrl'), { waitUntil: 'domcontentloaded' })
  return page
}

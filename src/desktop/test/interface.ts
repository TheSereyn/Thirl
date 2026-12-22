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
afterAll(() => browser.close())

/**
 * Opens the interface in a real browser, with a fake preload API. A real browser gives the tests
 * real focus, keys and accessible names.
 */
export async function openInterface(prepare?: (fake: Fake) => void): Promise<Page> {
  const page = await browser.newPage()
  pages.push(page)
  await page.addInitScript(installFakeApi)
  if (prepare) await page.addInitScript(`(${prepare.toString()})(window.fake)`)
  await page.goto(inject('pageUrl'))
  return page
}

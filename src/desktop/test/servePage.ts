import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import type { TestProject } from 'vitest/node'
import renderer from '../vite.renderer.config'
import { installFakeApi } from './fakeApi'

declare module 'vitest' {
  interface ProvidedContext {
    pageUrl: string
  }
}

/** Serves the interface to the tests, as electron-vite does during development. */
export default async function servePage(project: TestProject): Promise<() => Promise<void>> {
  const server = await createServer({
    ...renderer,
    configFile: false,
    root: 'src/renderer',
    logLevel: 'error',
    server: { host: '127.0.0.1' }
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('The page is not being served')
  await openOnce(url)
  project.provide('pageUrl', url)
  return () => server.close()
}

/** Lets the server compile the page, and the browser start, before a test counts its time. */
async function openOnce(url: string): Promise<void> {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.addInitScript(installFakeApi)
  await page.goto(url, { waitUntil: 'networkidle' })
  await browser.close()
}

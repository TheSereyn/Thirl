import { expect, test } from '@playwright/test'
import { enginesOf, launchThirl, networkSocketsOf } from './thirl'

test('has its fonts with it', async () => {
  const app = await launchThirl()
  const page = await app.firstWindow()
  await expect(page.getByText('Ready to connect')).toBeVisible()

  const fonts = await page.evaluate(() =>
    [...document.fonts].map(({ family, status }) => `${family.replaceAll('"', '')} ${status}`)
  )

  expect(fonts.toSorted()).toEqual(['Cascadia Mono loaded', 'Inter loaded', 'Space Grotesk loaded'])
  await app.close()
})

test('gives the page no way out, and opens no network port', async () => {
  const app = await launchThirl()
  const page = await app.firstWindow()
  await expect(page.getByText('Ready to connect')).toBeVisible()

  const found = await page.evaluate(async () => ({
    origin: location.origin,
    node: typeof Reflect.get(globalThis, 'require') + typeof Reflect.get(globalThis, 'process'),
    api: Object.keys(window.api),
    opened: window.open('https://example.com') !== null,
    notifications: await Notification.requestPermission(),
    outside: await fetch('https://example.com').then(
      () => 'reached',
      () => 'blocked'
    )
  }))
  expect(found).toEqual({
    origin: 'app://ui',
    node: 'undefinedundefined',
    api: ['engine', 'sessions', 'settings'],
    opened: false,
    notifications: 'denied',
    outside: 'blocked'
  })

  await page.evaluate(() => location.assign('https://example.com'))
  await page.waitForTimeout(500)
  expect(page.url()).toBe('app://ui/index.html')

  const [engine] = enginesOf(app)
  expect(engine).toBeDefined()
  // Playwright makes Electron open debugging ports, and child processes inherit them.
  const inherited = networkSocketsOf(app.process().pid!)
  expect(networkSocketsOf(engine!).filter((socket) => !inherited.includes(socket))).toEqual([])
  await app.close()
})

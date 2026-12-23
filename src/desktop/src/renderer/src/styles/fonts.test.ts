import { expect, test } from 'vitest'
import { openConnected } from '../../../../test/session'
import { openInterface } from '../../../../test/interface'

test('waits for the fonts, so that a terminal measures its columns with the right one', async () => {
  let sendFont = (): void => {}
  const asked = new Promise<void>((resolve) => (sendFont = resolve))
  const page = await openInterface(undefined, async (page) => {
    await page.route('**/CascadiaMono.woff2', async (route) => {
      await asked
      await route.continue()
    })
  })
  await page.waitForTimeout(300)
  expect(await page.locator('.xterm').count()).toBe(0)

  sendFont()

  await page.getByText('Ready to connect').waitFor()
  expect(await page.locator('.xterm').count()).toBe(1)
})

test('starts without a font that cannot be read', async () => {
  const page = await openInterface(undefined, (page) =>
    page.route('**/*.woff2', (route) => route.abort())
  )

  await page.getByText('Ready to connect').waitFor()
})

test('uses the three fonts that come with the app, with their weights and sizes', async () => {
  const page = await openConnected()
  const styleOf = (selector: string): Promise<string[]> =>
    page
      .locator(selector)
      .first()
      .evaluate((element) => {
        const { fontFamily, fontWeight, fontSize, lineHeight } = getComputedStyle(element)
        const [first] = fontFamily.split(',')
        return [first.replaceAll(/["']/g, ''), fontWeight, fontSize, lineHeight]
      })

  expect((await styleOf('.xterm-rows')).slice(0, 3)).toEqual(['Cascadia Mono', '400', '14px'])
  await page.keyboard.press('Control+Shift+T')
  expect((await styleOf('h2')).slice(0, 2)).toEqual(['Space Grotesk', '600'])
  expect(await styleOf('body')).toEqual(['Inter', '400', '16px', '24px'])
  expect((await styleOf('button')).slice(0, 2)).toEqual(['Inter', '500'])
  // Each from its own file, and from nowhere else.
  const requests = await page.evaluate(() =>
    performance.getEntriesByType('resource').map(({ name }) => name)
  )
  const fonts = requests.filter((name) => /\.(woff2?|ttf|otf)$/.test(name))
  expect(new Set(fonts.map((name) => new URL(name).pathname))).toEqual(
    new Set([
      '/fonts/space-grotesk/SpaceGrotesk[wght].woff2',
      '/fonts/inter/InterVariable.woff2',
      '/fonts/cascadia-mono/CascadiaMono.woff2'
    ])
  )
  const origin = new URL(page.url()).origin
  expect(requests.filter((name) => !name.startsWith(origin))).toEqual([])
})

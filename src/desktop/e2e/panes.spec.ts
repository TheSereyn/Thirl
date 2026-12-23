import { expect, test, type Page } from '@playwright/test'
import { startOpenSshServer } from './opensshServer'
import { answerPassword, launchThirl, readablePage, signIn } from './thirl'

function rowsOf(page: Page, index: number): Promise<string> {
  return page
    .getByRole('group', { name: /connected$/ })
    .nth(index)
    .locator('.xterm-rows')
    .innerText()
}

let asked = 0

/** What the shell on the host thinks the width of its terminal is. */
async function widthOf(page: Page, index: number): Promise<number> {
  // A name for each question, because the last answer can still be on the screen.
  const name = `width${++asked}`
  await page.keyboard.type(`echo "${name}:$(tput cols)."`)
  await page.keyboard.press('Enter')
  const answer = new RegExp(`${name}:(\\d+)\\.`)
  await expect.poll(() => rowsOf(page, index)).toMatch(answer)
  return Number(answer.exec(await rowsOf(page, index))![1])
}

test('splits a session, types in each half, and tells both shells their size', async () => {
  const server = await startOpenSshServer('--option', 'SetEnv LANG=C.UTF-8 TERM=xterm')
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await signIn(page, server.password)
    await expect.poll(() => rowsOf(page, 0)).toContain('ready>')
    const whole = await widthOf(page, 0)

    // The address is there already, and the host is trusted by now.
    await page.keyboard.press('Control+Shift+D')
    await expect(page.getByLabel('Address')).toBeFocused()
    await page.keyboard.press('Enter')
    await answerPassword(page, server.password)
    await expect.poll(() => rowsOf(page, 1)).toContain('ready>')
    const right = await widthOf(page, 1)
    await page.keyboard.press('Control+Shift+ArrowLeft')
    const left = await widthOf(page, 0)
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
    expect(left).toBeLessThan(whole / 2)

    const divider = page.getByRole('separator')
    await divider.focus()
    for (let press = 0; press < 10; press++) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Control+Shift+ArrowRight')
    expect(await widthOf(page, 1)).toBeLessThan(right)

    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await expect(page.getByRole('separator')).toHaveCount(0)
    expect(await widthOf(page, 0)).toBe(whole)
  } finally {
    await app.close()
    await server.stop()
  }
})

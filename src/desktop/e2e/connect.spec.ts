import { expect, test, type Page } from '@playwright/test'
import { startOpenSshServer } from './opensshServer'
import { launchThirl, readablePage } from './thirl'

test('connects with a password and runs a command, without a mouse', async () => {
  // Without a UTF-8 locale, the shell reads the bytes of ü as commands.
  const server = await startOpenSshServer('--option', 'SetEnv LANG=C.UTF-8')
  const app = await launchThirl()
  const logs: string[] = []
  app.process().stdout?.on('data', (data) => logs.push(String(data)))
  app.process().stderr?.on('data', (data) => logs.push(String(data)))
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()

    await page.keyboard.type(server.address)
    await signIn(page, 'not-the-password')
    await expect(page.getByRole('alert')).toContainText('Could not connect')

    // The address is still there, and has the focus.
    await signIn(page, server.password)
    const terminal = page.locator('.xterm-rows')
    await expect(terminal).toContainText('ready>')
    await page.keyboard.type('echo $((6 * 7)) grün')
    await page.keyboard.press('Enter')
    await expect(terminal).toContainText('42 grün')

    await page.keyboard.type('exit')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText('has ended')
    await expect(terminal).toContainText('42 grün')

    expect(logs.join('')).toMatch(/Session \w+ failed/)
    expect(logs.join('')).not.toContain('not-the-password')
    expect(logs.join('')).not.toContain(server.password)
  } finally {
    await app.close()
    await server.stop()
  }
})

/** Sends the address, accepts the key and answers with a password. */
async function signIn(page: Page, password: string): Promise<void> {
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('SHA256:')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel(/^Password/)).toBeFocused()
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
}

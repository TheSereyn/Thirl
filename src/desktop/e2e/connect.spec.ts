import { expect, test } from '@playwright/test'
import { startOpenSshServer } from './opensshServer'
import { launchThirl, readablePage } from './thirl'

test('connects with a password and runs a command, without a mouse', async () => {
  // Without a UTF-8 locale, the shell reads the bytes of ü as commands.
  const server = await startOpenSshServer('--option', 'SetEnv LANG=C.UTF-8')
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()

    await page.keyboard.type(server.address)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toContainText('SHA256:')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel(/^Password/)).toBeFocused()
    await page.keyboard.type(server.password)
    await page.keyboard.press('Enter')

    const terminal = page.locator('.xterm-rows')
    await expect(terminal).toContainText('ready>')
    await page.keyboard.type('echo $((6 * 7)) grün')
    await page.keyboard.press('Enter')
    await expect(terminal).toContainText('42 grün')

    await page.keyboard.type('exit')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText('has ended')
    await expect(terminal).toContainText('42 grün')
  } finally {
    await app.close()
    await server.stop()
  }
})

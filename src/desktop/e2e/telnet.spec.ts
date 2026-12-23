import { expect, test } from '@playwright/test'
import { startOpenSshServer } from './opensshServer'
import { startTelnetServer } from './telnetServer'
import { launchThirl, readablePage, signIn } from './thirl'

test('types in an SSH and a Telnet session side by side', async () => {
  const server = await startOpenSshServer()
  const old = await startTelnetServer()
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await signIn(page, server.password)
    const [ssh, telnet] = [0, 1].map((index) => page.locator('.xterm-rows').nth(index))
    await expect(ssh!).toContainText('ready>')

    await page.keyboard.press('Control+Shift+D')
    await expect(page.getByLabel('Address')).toBeFocused()
    await page.getByLabel('Kind of session').selectOption('Telnet')
    await page.getByLabel('Address').fill(old.address)
    await page.keyboard.press('Enter')
    await expect(telnet!).toContainText('Switch>')
    await expect(page.getByText('Not encrypted', { exact: true })).toHaveCount(2)

    // The host echoes, so each letter shows once.
    await page.keyboard.type('show version')
    await page.keyboard.press('Enter')
    await expect(telnet!).toContainText('SHOW VERSION')
    expect((await telnet!.innerText()).match(/show version/g)).toHaveLength(1)
    await page.keyboard.press('Control+Shift+B')
    await expect(telnet!).toContainText('[break]')

    await page.keyboard.press('Control+Shift+ArrowLeft')
    await page.keyboard.type('echo $((6 * 7))')
    await page.keyboard.press('Enter')
    await expect(ssh!).toContainText('42')
    await expect(ssh!).not.toContainText('VERSION')
    await expect(telnet!).not.toContainText('42')

    // Without the other pane it is wider, and the host hears that.
    const terminal = page.locator('.xterm-rows')
    const width = async (): Promise<number> => {
      const sizes = [...(await terminal.last().innerText()).matchAll(/\[(\d+)x\d+\]/g)]
      return Number(sizes.at(-1)?.[1])
    }
    const half = await width()
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await expect(terminal).toHaveCount(1)
    await expect.poll(width).toBeGreaterThan(half)
  } finally {
    await app.close()
    await old.stop()
    await server.stop()
  }
})

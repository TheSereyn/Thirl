import { expect, test, type ElectronApplication } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { startOpenSshServer } from './opensshServer'
import { launchThirl, readablePage } from './thirl'

const masterPassword = 'correct horse battery'

/** The files in a folder and below it that hold the text, as UTF-8 or as UTF-16. */
function filesWith(folder: string, text: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => {
      const bytes = readFileSync(file)
      return bytes.includes(text) || bytes.includes(Buffer.from(text, 'utf16le'))
    })
}

test('signs in with a saved password, also after a restart, and writes it nowhere in the clear', async () => {
  const folder = test.info().outputPath('user-data')
  const server = await startOpenSshServer()
  const logs: string[] = []
  const launch = async (): Promise<ElectronApplication> => {
    const app = await launchThirl()
    app.process().stdout?.on('data', (data) => logs.push(String(data)))
    app.process().stderr?.on('data', (data) => logs.push(String(data)))
    return app
  }
  try {
    const first = await launch()
    const page = await readablePage(first)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name').fill('Core')
    await form.getByRole('combobox', { name: 'Password' }).selectOption('Save a password')
    await form.getByLabel('New password').fill(server.password)
    await expect(form).toContainText('Nobody can recover it')
    await form.getByLabel('Master password', { exact: true }).fill(masterPassword)
    await form.getByLabel('Master password again').fill(masterPassword)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)

    const core = page
      .getByRole('list', { name: 'Saved hosts' })
      .getByRole('button', { name: 'Core' })
    await core.first().click()
    await page.getByRole('button', { name: 'Trust and connect' }).click()
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await first.close()

    expect(statSync(join(folder, 'vault')).mode & 0o777).toBe(0o600)
    expect(filesWith(folder, server.password)).toEqual([])
    expect(filesWith(folder, masterPassword)).toEqual([])

    const second = await launch()
    const again = await readablePage(second)
    const saved = again.getByRole('list', { name: 'Saved hosts' })
    await saved.getByRole('button', { name: 'Core' }).first().click()
    await expect(again.getByLabel('Master password')).toBeFocused()
    await again.keyboard.type('not the right one')
    await again.keyboard.press('Enter')
    await expect(again.getByRole('alert')).toContainText('not the master password')
    await again.keyboard.type(masterPassword)
    await again.keyboard.press('Enter')
    await expect(again.locator('.xterm-rows:visible')).toContainText('ready>')
    await again.keyboard.press('Control+Shift+W')
    await again.getByRole('button', { name: 'End the session and close' }).click()
    await second.close()
    expect(filesWith(folder, server.password)).toEqual([])
    expect(filesWith(folder, masterPassword)).toEqual([])
    expect(logs.join('')).not.toContain(server.password)
    expect(logs.join('')).not.toContain(masterPassword)
  } finally {
    await server.stop()
  }
})

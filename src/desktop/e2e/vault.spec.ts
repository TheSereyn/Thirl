import { expect, test, type ElectronApplication, type Locator } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { startOpenSshServer } from './opensshServer'
import { launchThirl, readablePage } from './thirl'

const masterPassword = 'correct horse battery'
const newMasterPassword = 'staple battery horse'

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

/** Answers the question about a new host, which is a window of the system that a test cannot reach. */
async function answerNewHost(app: ElectronApplication, button: number): Promise<void> {
  await app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async (...args: unknown[]) => {
      const { message } = args.at(-1) as Electron.MessageBoxOptions
      Object.assign(globalThis, { asked: message })
      return { response, checkboxChecked: false }
    }
  }, button)
}

/** What that window asked last. */
function askedAbout(app: ElectronApplication): Promise<string> {
  return app.evaluate(() => String((globalThis as { asked?: string }).asked))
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

    const changing = await launch()
    const settings = await readablePage(changing)
    await settings.getByRole('button', { name: 'Settings' }).click()
    await settings.getByRole('button', { name: 'Change the master password' }).click()
    await settings.getByLabel('Current master password').fill(masterPassword)
    await settings.getByLabel('New master password', { exact: true }).fill(newMasterPassword)
    await settings.getByLabel('New master password again').fill(newMasterPassword)
    await settings.keyboard.press('Enter')
    await expect(settings.getByRole('status').filter({ hasText: 'is changed' })).toBeVisible()
    await changing.close()
    expect(filesWith(folder, newMasterPassword)).toEqual([])

    const second = await launch()
    const again = await readablePage(second)
    const saved = again.getByRole('list', { name: 'Saved hosts' })
    await saved.getByRole('button', { name: 'Core' }).first().click()
    await expect(again.getByLabel('Master password')).toBeFocused()
    await again.keyboard.type(masterPassword)
    await again.keyboard.press('Enter')
    await expect(again.getByRole('alert')).toContainText('not the master password')
    await again.keyboard.type(newMasterPassword)
    await again.keyboard.press('Enter')
    await expect(again.locator('.xterm-rows:visible')).toContainText('ready>')
    await again.keyboard.press('Control+Shift+W')
    await again.getByRole('button', { name: 'End the session and close' }).click()
    await second.close()
    expect(filesWith(folder, server.password)).toEqual([])
    expect(filesWith(folder, masterPassword)).toEqual([])
    expect(logs.join('')).not.toContain(server.password)
    expect(logs.join('')).not.toContain(masterPassword)
    expect(logs.join('')).not.toContain(newMasterPassword)
  } finally {
    await server.stop()
  }
})

test('several hosts share a saved password, and one that a host refused is sent only after a question', async () => {
  const server = await startOpenSshServer()
  try {
    const app = await launchThirl()
    const page = await readablePage(app)
    const add = async (name: string, address: string): Promise<Locator> => {
      await page.getByRole('button', { name: 'Add host' }).click()
      const form = page.getByRole('dialog', { name: 'Add host' })
      await form.getByLabel('Address').fill(address)
      await form.getByLabel('Name (optional)').fill(name)
      return form
    }
    const how = { name: 'Password', exact: true }
    const wrong = await add('Core', server.address)
    await wrong.getByRole('combobox', how).selectOption('Save a password')
    await wrong.getByLabel('New password').fill('not the right one')
    await wrong.getByLabel('Name of the password').fill('Lab')
    await wrong.getByLabel('Master password', { exact: true }).fill(masterPassword)
    await wrong.getByLabel('Master password again').fill(masterPassword)
    await wrong.getByRole('button', { name: 'Save' }).click()
    await expect(wrong).toHaveCount(0)
    const shared = await add('Edge', server.address.replace('127.0.0.1', 'localhost'))
    await shared.getByRole('combobox', how).selectOption('Choose a saved password')
    await shared.getByRole('combobox', { name: 'Saved password' }).selectOption('Lab')
    await shared.getByRole('button', { name: 'Save' }).click()
    await expect(shared).toHaveCount(0)

    const hosts = page.getByRole('list', { name: 'Saved hosts' })
    await hosts.getByRole('button', { name: 'Core' }).first().click()
    await page.getByRole('button', { name: 'Trust and connect' }).click()
    await expect(page.getByRole('alert')).toContainText('did not accept the saved password')
    await hosts.getByRole('button', { name: 'Edge' }).first().click()
    await page.getByRole('button', { name: 'Trust and connect' }).click()
    const question = page.getByRole('dialog', { name: 'Send the saved password to this host?' })
    await expect(question).toContainText('did not accept the saved password “Lab”')
    await question.getByRole('button', { name: 'Type the host’s password instead' }).click()
    await expect(page.getByLabel(/^Password for .*@localhost/)).toBeFocused()
    await page.keyboard.type(server.password)
    await page.keyboard.press('Enter')
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')

    // Back at the first one, the right password takes the place of the wrong one, for both.
    await page.getByRole('tab', { name: 'Core' }).click()
    await expect(page.getByRole('alert')).toContainText('the saved password “Lab”')
    await page
      .getByRole('checkbox', { name: 'Update the saved password “Lab”, which 2 hosts use' })
      .check()
    await expect(page.getByLabel('Update it for')).toHaveValue('all')
    await page.getByLabel(/^Password for .*@127/).fill(server.password)
    await page.keyboard.press('Enter')
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')
    for (const name of ['Edge', 'Core']) {
      await page.getByRole('tab', { name }).click()
      await page.keyboard.press('Control+Shift+W')
      await page.getByRole('button', { name: 'End the session and close' }).click()
    }

    // At the other one it is new, so a window of the system asks, where the page cannot answer.
    await hosts.getByRole('button', { name: 'Edge' }).first().click()
    await answerNewHost(app, 1)
    await question.getByRole('button', { name: 'Send it…' }).click()
    await expect.poll(() => askedAbout(app)).toContain('a saved password to localhost:')
    await expect(question).toBeVisible()
    await answerNewHost(app, 0)
    await question.getByRole('button', { name: 'Send it…' }).click()
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await hosts.getByRole('button', { name: 'Edge' }).first().click()
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()

    // Once it is deleted, its hosts ask again.
    await page.getByRole('button', { name: 'Settings' }).click()
    const passwords = page.getByRole('region', { name: 'Saved passwords' })
    await expect(passwords.getByRole('listitem')).toContainText('Used by Core, Edge')
    await passwords.getByRole('button', { name: 'Rename Lab' }).click()
    await passwords.getByLabel('New name').fill('Rack')
    await page.keyboard.press('Enter')
    await passwords.getByRole('button', { name: 'Delete Rack' }).click()
    await expect(passwords).toContainText('2 hosts use it')
    await passwords.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(passwords).toContainText('There are none')
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await hosts.getByRole('button', { name: 'Edge' }).first().click()
    await expect(page.getByLabel(/^Password for .*@localhost/)).toBeFocused()
    await app.close()
  } finally {
    await server.stop()
  }
})

test('a password typed at the sign-in is saved once the host accepted it, and not without the vault', async () => {
  const folder = test.info().outputPath('user-data')
  const server = await startOpenSshServer()
  try {
    const app = await launchThirl()
    const page = await readablePage(app)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name (optional)').fill('Core')
    await form.getByRole('button', { name: 'Save' }).click()
    const core = page.getByRole('list', { name: 'Saved hosts' }).getByRole('button', {
      name: 'Core'
    })
    const terminal = page.locator('.xterm-rows:visible')
    const signIn = async (password: string): Promise<void> => {
      await page.getByLabel(/^Password for/).fill(password)
      await page.keyboard.press('Enter')
    }
    const box = page.getByRole('checkbox', { name: 'Save password' })
    const prompt = page.getByRole('dialog', { name: 'Save the password?' })

    await core.first().click()
    await page.getByRole('button', { name: 'Trust and connect' }).click()
    await expect(box).not.toBeChecked()
    await box.check()
    await signIn('not the right one')
    await expect(page.getByRole('alert')).toContainText('did not accept')
    await expect(prompt).toHaveCount(0)
    await signIn(server.password)
    await expect(prompt).toContainText('Nobody can recover it')
    await prompt.getByRole('button', { name: 'Don’t save' }).click()
    await expect(page.getByRole('form', { name: 'Password' })).toContainText('was not saved')
    await expect(terminal).toContainText('ready>')
    expect(readdirSync(folder)).not.toContain('vault')
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()

    await core.first().click()
    await box.check()
    await signIn(server.password)
    await prompt.getByLabel('Master password', { exact: true }).fill(masterPassword)
    await prompt.getByLabel('Master password again').fill(masterPassword)
    await prompt.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(prompt).toHaveCount(0)
    await expect
      .poll(() => readFileSync(join(folder, 'hosts.json'), 'utf8'))
      .toContain('passwordId')
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()

    await core.first().click()
    await expect(terminal).toContainText('ready>')
    await expect(page.getByLabel(/^Password for/)).toHaveCount(0)
    await app.close()
    expect(filesWith(folder, server.password)).toEqual([])
  } finally {
    await server.stop()
  }
})

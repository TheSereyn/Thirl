import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { startOpenSshServer } from './opensshServer'
import { acceptKey, launchThirl, readablePage } from './thirl'

test('signs in with a key file, and saves only where it is', async () => {
  const keyFile = test.info().outputPath('id_ed25519')
  const passphrase = 'open sesame'
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', passphrase, '-f', keyFile])
  const publicKey = readFileSync(`${keyFile}.pub`, 'utf8').trim()
  const server = await startOpenSshServer(
    ...['--authorized-key', publicKey, '--option', 'PasswordAuthentication no']
  )
  const app = await launchThirl()
  try {
    // A test cannot reach a window of the system.
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, keyFile)
    const page = await readablePage(app)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name').fill('Core')
    await form.getByLabel('Sign in with').selectOption('Key file')
    await form.getByRole('button', { name: 'Choose file…' }).click()
    await expect(form.getByRole('textbox', { name: 'Key file' })).toHaveValue(keyFile)
    await form.getByRole('button', { name: 'Save' }).click()

    await page.getByRole('list', { name: 'Saved hosts' }).getByText('Core').click()
    await acceptKey(page)
    await expect(page.getByLabel('Passphrase')).toBeFocused()
    await page.keyboard.type(passphrase)
    await page.keyboard.press('Enter')
    await expect(page.locator('.xterm-rows')).toContainText('ready>')

    const folder = await app.evaluate(({ app }) => app.getPath('userData'))
    const hosts = JSON.parse(readFileSync(`${folder}/hosts.json`, 'utf8'))
    expect(JSON.stringify(hosts)).toContain(JSON.stringify(keyFile))
    expect(JSON.stringify(hosts)).not.toMatch(/open sesame|PRIVATE KEY/)
  } finally {
    await app.close()
    await server.stop()
  }
})

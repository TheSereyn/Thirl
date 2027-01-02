import { expect, test } from '@playwright/test'
import { startOpenSshServer } from './opensshServer'
import { acceptKey, answerPassword, launchThirl, readablePage } from './thirl'

const oldSwitch = [
  ...['--option', 'KexAlgorithms diffie-hellman-group14-sha1'],
  ...['--option', 'HostKeyAlgorithms ssh-rsa', '--host-key', 'rsa'],
  ...['--option', 'Ciphers aes128-cbc', '--option', 'MACs hmac-sha1']
]

test('connects to an old switch once the user allows older algorithms for it', async () => {
  const server = await startOpenSshServer(...oldSwitch)
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name').fill('Old switch')
    await form.getByRole('button', { name: 'Save' }).click()
    const host = page.getByRole('list', { name: 'Saved hosts' }).getByText('Old switch')
    await host.click()
    await expect(page.getByRole('alert')).toContainText('offers only old')

    await page.getByRole('button', { name: 'Actions for Old switch' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit host' })
    await edit.getByLabel('Allow older algorithms').check()
    await expect(edit.getByText('Older algorithms are less safe')).toBeVisible()
    await edit.getByRole('button', { name: 'Save' }).click()
    await host.click()
    await acceptKey(page)
    await answerPassword(page, server.password)

    await expect(page.locator('.xterm-rows')).toContainText('ready>')
    await expect(page.getByRole('tabpanel')).toContainText(
      'Older algorithms diffie-hellman-group14-sha1, ssh-rsa, aes128-cbc, hmac-sha1'
    )
  } finally {
    await app.close()
    await server.stop()
  }
})

test('offers to allow older algorithms when a connection fails', async () => {
  const server = await startOpenSshServer(...oldSwitch)
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText(
      'diffie-hellman-group14-sha1, ssh-rsa, aes128-cbc, hmac-sha1'
    )
    await page.getByRole('button', { name: 'Allow and connect' }).click()
    await acceptKey(page)
    await answerPassword(page, server.password)

    await expect(page.locator('.xterm-rows')).toContainText('ready>')
  } finally {
    await app.close()
    await server.stop()
  }
})

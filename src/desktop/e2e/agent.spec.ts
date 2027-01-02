import { expect, test } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startOpenSshServer } from './opensshServer'
import { acceptKey, launchThirl, readablePage } from './thirl'

test('signs in with a key that only the SSH agent has', async () => {
  // Short, because the path of a socket has to be.
  const folder = mkdtempSync(join(tmpdir(), 'thirl-'))
  const env = { ...process.env, SSH_AUTH_SOCK: join(folder, 'agent') }
  const agent = spawn('ssh-agent', ['-D', '-a', env.SSH_AUTH_SOCK], { stdio: 'ignore' })
  await expect.poll(() => existsSync(env.SSH_AUTH_SOCK)).toBe(true)
  const keyFile = join(folder, 'id_ed25519')
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'kim@work', '-f', keyFile])
  execFileSync('ssh-add', ['-q', keyFile], { env })
  const publicKey = readFileSync(`${keyFile}.pub`, 'utf8').trim()
  rmSync(keyFile)
  const server = await startOpenSshServer(
    ...['--authorized-key', publicKey, '--option', 'PasswordAuthentication no']
  )
  const app = await launchThirl(env)
  try {
    // A test cannot reach a window of the system.
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
    })
    const page = await readablePage(app)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name').fill('Core')
    await form.getByLabel('Sign in with').selectOption('SSH agent')
    await expect(form.getByText('1 key found.')).toBeVisible()
    await form.getByRole('combobox', { name: 'Key', exact: true }).selectOption({ index: 1 })
    await form.getByRole('button', { name: 'Save' }).click()

    await page.getByRole('list', { name: 'Saved hosts' }).getByText('Core').click()
    await acceptKey(page)
    await expect(page.locator('.xterm-rows')).toContainText('ready>')

    const data = await app.evaluate(({ app }) => app.getPath('userData'))
    const { hosts } = JSON.parse(readFileSync(`${data}/hosts.json`, 'utf8'))
    expect(hosts[0].agent).toEqual({ key: expect.stringMatching(/^SHA256:/) })
  } finally {
    await app.close()
    await server.stop()
    agent.kill()
    rmSync(folder, { recursive: true })
  }
})

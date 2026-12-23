import { expect, test } from '@playwright/test'
import { startOpenSshServer, type OpenSshServer } from './opensshServer'
import { acceptKey, answerPassword, launchThirl, readablePage, signIn } from './thirl'

test('connects with a password and runs a command, without a mouse', async () => {
  // Without a UTF-8 locale, the shell reads the bytes of ü as commands.
  const server = await startOpenSshServer(
    ...['--option', 'SetEnv LANG=C.UTF-8'],
    ...['--option', 'MaxAuthTries 2']
  )
  const app = await launchThirl()
  const logs: string[] = []
  app.process().stdout?.on('data', (data) => logs.push(String(data)))
  app.process().stderr?.on('data', (data) => logs.push(String(data)))
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()

    await page.keyboard.type(server.address)
    await signIn(page, 'not-the-password')
    await expect(page.getByRole('alert')).toContainText('did not accept that password')
    await answerPassword(page, 'not-the-password')
    await expect(page.getByRole('alert')).toContainText('allows no more attempts')

    // The address is still there, and has the focus. The host is trusted by now.
    await page.keyboard.press('Enter')
    await answerPassword(page, 'not-the-password')
    await expect(page.getByRole('alert')).toContainText('did not accept that password')
    await answerPassword(page, server.password)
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

test('answers the questions of a host that takes nothing else', async () => {
  const server = await startOpenSshServer('--questions', 'yes')
  const app = await launchThirl()
  const logs: string[] = []
  app.process().stdout?.on('data', (data) => logs.push(String(data)))
  app.process().stderr?.on('data', (data) => logs.push(String(data)))
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await acceptKey(page)

    await expect(page.getByRole('dialog')).toContainText('Use the code from your app.')
    for (const [question, answer] of [
      ['Name of your device:', 'phone'],
      ['Code:', '246810'],
      ['Password:', server.password]
    ]) {
      await expect(page.getByLabel(question)).toBeFocused()
      await page.keyboard.type(answer)
      await page.keyboard.press('Enter')
    }

    await expect(page.locator('.xterm-rows')).toContainText('ready>')
    expect(logs.join('')).not.toContain('246810')
    expect(logs.join('')).not.toContain(server.password)
  } finally {
    await app.close()
    await server.stop()
  }
})

test('remembers a trusted host after a restart, and blocks it when its key has changed', async () => {
  const first = await startOpenSshServer()
  try {
    await trustHost(first)

    const app = await launchThirl()
    try {
      const page = await app.firstWindow()
      await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
      await page.keyboard.type(first.address)
      await page.keyboard.press('Enter')
      await expect(page.getByLabel(/^Password/)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('alert')).toContainText('You ended the session')

      // The same address with another key, as when someone else answers.
      await first.stop()
      const second = await startOpenSshServer('--port', first.address.split(':')[1])
      try {
        await page.keyboard.press('Enter')
        const warning = page.getByRole('alertdialog')
        await expect(warning).toContainText('Blocked')
        await expect(warning).toContainText('Nothing was sent, including your password')
        await page.keyboard.press('Escape')
        await expect(page.getByRole('alert')).toContainText('stays blocked')
      } finally {
        await second.stop()
      }
    } finally {
      await app.close()
    }
  } finally {
    await first.stop()
  }
})

async function trustHost(server: OpenSshServer): Promise<void> {
  const app = await launchThirl()
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await signIn(page, server.password)
    await expect(page.getByRole('button', { name: 'End session' })).toBeVisible()
  } finally {
    await app.close()
  }
}

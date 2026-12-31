import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { startOpenSshServer, type OpenSshServer } from './opensshServer'
import { startRelay, type Relay } from './relay'
import { acceptKey, answerPassword, launchThirl, readablePage } from './thirl'

let server: OpenSshServer
let relay: Relay
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  server = await startOpenSshServer()
  const [user, port] = server.address.split('@127.0.0.1:')
  relay = await startRelay(Number(port))
  app = await launchThirl()
  page = await readablePage(app)
  await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
  await page.keyboard.type(`${user}@127.0.0.1:${relay.port}`)
  await acceptKey(page)
  await answerPassword(page, server.password)
})

test.afterEach(async () => {
  await app.close()
  await relay.stop()
  await server.stop()
})

/** Runs a command in the shell that has the focus, and waits for its output. */
async function run(command: string, output: string): Promise<void> {
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
  await expect(page.locator('.xterm-rows:visible')).toContainText(output)
}

test('gets a working shell again after the connection is cut, and asks only when it has to', async () => {
  const terminal = page.locator('.xterm-rows:visible')
  await expect(terminal).toContainText('ready>')
  await run('echo $((6 * 7))', '42')

  relay.cut()

  // Nobody presses anything.
  await expect(page.getByText('Trying again', { exact: false }).first()).toBeVisible()
  await expect(page.locator('.xterm-helper-textarea:focus')).toBeAttached()
  await run('echo $((7 * 8))', '56')
  await expect(terminal).toContainText('42')

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('checkbox', { name: 'Keep passwords in memory' }).uncheck()
  await page.keyboard.press('Escape')
  relay.cut()

  await expect(page.getByRole('dialog')).toBeFocused()
  await page.keyboard.press('Tab')
  await answerPassword(page, server.password)
  await expect(page.locator('.xterm-helper-textarea:focus')).toBeAttached()
  await run('echo $((8 * 9))', '72')
})

test('keeps a session after its host is changed, and asks for the password again when it restarts', async () => {
  const [user] = server.address.split('@')
  const other = await startRelay(Number(server.address.split(':')[1]))
  const change = async (address: string): Promise<void> => {
    await page.getByRole('button', { name: 'Actions for Core' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await page.getByRole('dialog').getByLabel('Address').fill(address)
    await page.keyboard.press('Enter')
  }
  try {
    await expect(page.locator('.xterm-rows:visible')).toContainText('ready>')
    await run('echo $((6 * 7))', '42')
    await page.getByRole('button', { name: 'Save host' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('Core')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tab', { name: 'Core, connected' })).toBeVisible()

    await change(`${user}@127.0.0.1:${other.port}`)
    await expect(page.getByRole('button', { name: 'Keep current session' })).toBeFocused()
    await page.keyboard.press('Enter')
    const kept = page.getByRole('tab', { name: 'Core, connected, earlier details' })
    await expect(kept).toBeVisible()
    relay.cut()
    // To the earlier address, where the password belongs, so nothing asks.
    await expect(page.getByText('Trying again', { exact: false }).first()).toBeVisible()
    await expect(kept).toBeVisible()
    await page.locator('.xterm-screen:visible').click()
    await run('echo $((7 * 8))', '56')

    await change(`${user}@localhost:${other.port}`)
    await page.getByRole('button', { name: 'Restart session' }).click()
    await expect(page.getByRole('dialog')).toContainText('SHA256:')
    await page.getByRole('dialog').getByRole('button', { name: 'Trust and connect' }).click()
    await answerPassword(page, server.password)
    await expect(page.getByRole('tab', { name: 'Core, connected', exact: true })).toBeVisible()
    await expect(page.getByRole('tab')).toHaveCount(1)
    await run('echo $((8 * 9))', '72')
    // Below what the last session printed.
    await expect(page.locator('.xterm-rows:visible')).toContainText('56')
  } finally {
    await other.stop()
  }
})

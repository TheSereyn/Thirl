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

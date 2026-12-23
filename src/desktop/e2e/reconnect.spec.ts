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

test('gets a working shell again after the connection is cut', async () => {
  const terminal = page.locator('.xterm-rows:visible')
  await expect(terminal).toContainText('ready>')
  await page.keyboard.type('echo $((6 * 7))')
  await page.keyboard.press('Enter')
  await expect(terminal).toContainText('42')

  relay.cut()

  // Nobody presses anything until the host asks for the password.
  await expect(page.getByRole('dialog')).toBeFocused()
  await page.keyboard.press('Tab')
  await answerPassword(page, server.password)
  await expect(page.locator('.xterm-helper-textarea:focus')).toBeAttached()
  await page.keyboard.type('echo $((7 * 8))')
  await page.keyboard.press('Enter')
  await expect(terminal).toContainText('56')
  await expect(terminal).toContainText('42')
})

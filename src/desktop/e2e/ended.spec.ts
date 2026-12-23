import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { startOpenSshServer, type OpenSshServer } from './opensshServer'
import { acceptKey, answerPassword, enginesOf, isRunning, launchThirl, readablePage } from './thirl'

let server: OpenSshServer
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  server = await startOpenSshServer()
  app = await launchThirl()
  page = await readablePage(app)
  await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
  await page.keyboard.type(server.address)
  await acceptKey(page)
  await answerPassword(page, server.password)
  await run('echo $((6 * 7))', '42')
})

test.afterEach(async () => {
  await app.close()
  await server.stop()
})

/** Runs a command on the host, and waits for its output. */
async function run(command: string, output: string): Promise<void> {
  const terminal = page.locator('.xterm-rows')
  await expect(terminal).toContainText('ready>')
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
  await expect(terminal).toContainText(output)
}

/** Presses Reconnect and signs in. The key was trusted, so nothing asks for it. */
async function reconnect(): Promise<void> {
  await expect(page.getByRole('button', { name: 'Reconnect' })).toBeEnabled()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await answerPassword(page, server.password)
  // The old output has a prompt too, so that says nothing about the new shell.
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused()
}

/** Answers the question about closing, which is a window of the system that a test cannot reach. */
async function answerClosing(button: number): Promise<void> {
  await app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async (...args: unknown[]) => {
      const { message } = args.at(-1) as Electron.MessageBoxOptions
      Object.assign(globalThis, { asked: message })
      return { response, checkboxChecked: false }
    }
  }, button)
}

function closeWindow(): Promise<void> {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
}

test('reconnects below the old output after the shell has ended', async () => {
  await page.keyboard.type('exit')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('has ended')

  await reconnect()

  await run('echo $((7 * 8))', '56')
  await expect(page.locator('.xterm-rows')).toContainText('42')
})

test('recovers when the engine is killed', async () => {
  const [engine] = enginesOf(app)
  process.kill(engine!, 'SIGKILL')
  await expect(page.getByRole('alert')).toContainText('stopped unexpectedly')

  await reconnect()

  await run('echo $((7 * 8))', '56')
  await expect(page.locator('.xterm-rows')).toContainText('42')
  expect(enginesOf(app)).not.toContain(engine)
})

test('asks before closing ends the session, and leaves nothing running', async () => {
  const [engine] = enginesOf(app)
  await answerClosing(1)
  await closeWindow()
  await expect
    .poll(() => app.evaluate(() => (globalThis as { asked?: string }).asked))
    .toBe('Close Thirl and end the session?')
  await run('echo $((7 * 8))', '56')

  await answerClosing(0)
  const closed = app.waitForEvent('close')
  await closeWindow()

  await closed
  await expect.poll(() => isRunning(engine!)).toBe(false)
})

test('closes without a question when the session has ended', async () => {
  await page.keyboard.type('exit')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('has ended')
  await answerClosing(1)

  const closed = app.waitForEvent('close')
  await closeWindow()

  await closed
})

import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { startOpenSshServer, type OpenSshServer } from './opensshServer'
import { launchThirl, readablePage, signIn } from './thirl'

let server: OpenSshServer
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  server = await startOpenSshServer('--option', 'SetEnv LANG=C.UTF-8')
  app = await launchThirl()
  page = await readablePage(app)
  await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
  await page.keyboard.type(server.address)
  await signIn(page, server.password)
  await expect.poll(lastRow).toBe('ready>')
})

test.afterEach(async () => {
  await app.close()
  await server.stop()
})

/** Every row of the terminal, also the empty ones. */
async function rows(): Promise<string[]> {
  const texts = await page.locator('.xterm-rows > div').allInnerTexts()
  return texts.map((text) => text.replaceAll('\u00a0', ' ').trimEnd())
}

async function lastRow(): Promise<string | undefined> {
  return (await rows()).filter(Boolean).at(-1)
}

async function run(command: string): Promise<void> {
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
}

function resize(width: number, height: number): Promise<void> {
  return app.evaluate(
    ({ BrowserWindow }, [width, height]) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(width!, height!),
    [width, height]
  )
}

/** Checks a full-screen program at the first size, in a smaller window and in a larger one. */
async function atEverySize(check: () => Promise<void>): Promise<void> {
  await check()
  for (const [width, height] of [
    [700, 420],
    [1100, 760]
  ] as const) {
    const before = (await rows()).length
    await resize(width, height)
    await expect.poll(async () => (await rows()).length).not.toBe(before)
    await check()
  }
}

/** The file from its first line, down to the row above the program's own last one. */
async function expectNumbersToTheBottom(): Promise<void> {
  await expect
    .poll(async () => {
      const text = (await rows()).slice(0, -1)
      return text.length > 5 && text.every((row, index) => row === String(index + 1))
    })
    .toBe(true)
}

test('vi fills the terminal at every size, and gives the screen back', async () => {
  await run('seq 1 200 > numbers; vi numbers')
  await atEverySize(expectNumbersToTheBottom)

  await page.keyboard.type('G')
  await expect.poll(async () => (await rows()).at(-2)).toBe('200')
  await run(':q!')

  await expect.poll(lastRow).toBe('ready>')
  expect((await rows()).join('\n')).toContain('vi numbers')
})

test('less fills the terminal at every size, and gives the screen back', async () => {
  await run('seq 1 200 > numbers; less numbers')
  await atEverySize(expectNumbersToTheBottom)

  await page.keyboard.type('G')
  await expect.poll(async () => (await rows()).at(-2)).toBe('200')
  await page.keyboard.type('q')

  await expect.poll(lastRow).toBe('ready>')
  expect((await rows()).join('\n')).toContain('less numbers')
})

test('htop fills the terminal at every size, and gives the screen back', async () => {
  await run('htop')
  await atEverySize(async () => {
    await expect.poll(async () => (await rows()).at(-1)).toMatch(/^F1Help/)
    await expect.poll(async () => (await rows()).join('\n')).toMatch(/^ *PID.*USER/m)
  })

  await page.keyboard.type('q')

  await expect.poll(lastRow).toBe('ready>')
  expect((await rows()).join('\n')).not.toContain('F1Help')
})

test('pastes several lines as one, and copies with the keyboard', async () => {
  await app.evaluate(({ clipboard }) => clipboard.writeText('echo one\necho two'))
  await page.keyboard.press('Control+Shift+V')

  // The shell waits for Enter, because it knows that this was a paste.
  await expect.poll(lastRow).toBe('echo two')
  expect((await rows()).filter((row) => row === 'one')).toEqual([])
  await page.keyboard.press('Enter')
  await expect.poll(rows).toEqual(expect.arrayContaining(['one', 'two']))

  const row = (await rows()).indexOf('two')
  const box = await page.locator('.xterm-rows > div').nth(row).boundingBox()
  await page.mouse.dblclick(box!.x + 5, box!.y + box!.height / 2)
  await page.keyboard.press('Control+c')

  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('two')
})

test('copies and pastes with the menu of the mouse', async () => {
  // The menu is a window of the system that a test cannot reach, so this chooses from it at once.
  const choose = (role: string): Promise<void> =>
    app.evaluate(({ Menu }, role) => {
      Menu.prototype.popup = function (options) {
        const item = this.items.find((item) => item.role === role)
        const window = options?.window as Electron.BrowserWindow
        if (item?.enabled) item.click(undefined, window, window.webContents)
      }
    }, role)
  const box = await page.locator('.xterm-rows').boundingBox()
  const word = [box!.x + 5, box!.y + 5] as const

  await page.mouse.dblclick(...word)
  await choose('copy')
  await page.mouse.click(...word, { button: 'right' })
  await expect
    .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
    .toMatch(/^ready>?$/)

  await app.evaluate(({ clipboard }) => clipboard.writeText('echo $((6 * 7))'))
  await choose('paste')
  await page.mouse.click(...word, { button: 'right' })
  await expect.poll(lastRow).toBe('ready> echo $((6 * 7))')
})

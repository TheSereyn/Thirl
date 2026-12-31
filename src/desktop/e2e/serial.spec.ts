import { expect, test, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { rmSync, symlinkSync } from 'node:fs'
import { launchThirl, readablePage } from './thirl'

interface Device {
  /** The port that it is on. */
  port: string
  /** What it got so far. */
  received: () => string
  print: (text: string) => void
  unplug: () => void
}

/**
 * A device on a pseudo-terminal, which `script` holds open. It has no control lines and no real line settings. Its port
 * is a link, as those in /dev/serial/by-id are, because another program can get the same pseudo-terminal at once.
 */
async function plugIn(): Promise<Device> {
  const script = spawn('script', ['-qefc', 'echo "[$(tty)]"; exec sleep 600', '/dev/null'])
  let output = ''
  script.stdout.on('data', (data: Buffer) => (output += data.toString()))
  const name = /\[(\/dev\/pts\/\d+)\]\s+/
  await expect.poll(() => output).toMatch(name)
  const port = test.info().outputPath('ttyUSB0')
  symlinkSync(name.exec(output)![1]!, port)
  output = ''
  return {
    port,
    received: () => output,
    print: (text) => void script.stdin.write(text),
    unplug: () => {
      rmSync(port, { force: true })
      script.kill()
    }
  }
}

/** Without the clipboard, because all apps on a display share that, and other tests run beside this one. */
async function paste(page: Page, text: string): Promise<void> {
  await page.locator('.xterm-helper-textarea').evaluate((field, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
  }, text)
}

test('works on the console of a device until it is unplugged', async () => {
  test.skip(process.platform === 'win32', 'Windows has no pseudo-terminal that is a serial port.')
  const device = await plugIn()
  const app = await launchThirl()
  try {
    const page = await readablePage(app)
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.getByLabel('Kind of session').selectOption('Serial')
    // Whatever ports this computer has, the one of the test is not among them.
    const name = page.getByLabel('Name of the port')
    await expect(page.getByRole('combobox', { name: 'Port' })).not.toContainText('Looking')
    if (!(await name.isVisible())) {
      await page.getByRole('combobox', { name: 'Port' }).selectOption('Other…')
    }
    await name.fill(device.port)
    await page.keyboard.press('Enter')
    await expect(page.getByText('Local serial link')).toBeVisible()

    device.print('Switch>')
    const terminal = page.locator('.xterm-rows')
    await expect(terminal).toContainText('Switch>')
    await page.keyboard.type('enable')
    await page.keyboard.press('Enter')
    await expect.poll(device.received).toBe('enable\r')

    // A paste goes out line by line, and what is typed meanwhile comes after it.
    const lines = Array.from({ length: 20 }, (_, index) => `interface ${index}`)
    await paste(page, lines.join('\n') + '\n')
    await page.keyboard.type('exit')
    await expect(page.getByRole('group', { name: 'Paste' })).toContainText('of 20 lines sent')
    await expect.poll(device.received).toBe(`enable\r${lines.join('\r')}\rexit`)
    await expect(page.getByRole('group', { name: 'Paste' })).toHaveCount(0)

    // After Stop, nothing more of it arrives.
    await paste(page, lines.join('\n') + '\n')
    await page.getByRole('button', { name: 'Stop the paste' }).click()
    await expect(page.getByRole('group', { name: 'Paste' })).toHaveCount(0)
    await expect(terminal).toBeVisible()
    await page.keyboard.type('END')
    await expect.poll(device.received).toMatch(/END$/)
    expect(device.received().match(/interface 19/g)).toHaveLength(1)

    device.unplug()
    await expect(page.getByRole('alert')).toContainText(`${device.port} is gone`)
    await expect(page.getByRole('button', { name: 'Reconnect' })).toBeEnabled()
    await expect(terminal).toContainText('Switch>')
    await page.getByRole('button', { name: 'Reconnect' }).click()
    await expect(page.getByRole('alert')).toContainText('no serial port called')
  } finally {
    await app.close()
    device.unplug()
  }
})

import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, change, expectFocus, openReady, tabs, TERMINAL } from '../../../../test/session'
import type { ControlLines, EndReason, PortGroup } from '../../../shared/session'

const kind = 'Kind of session'

const usual = {
  baudRate: 9600,
  dataBits: 8,
  parity: 'none',
  stopBits: 1,
  flowControl: 'none',
  dtr: true,
  rts: true,
  pasteWaitMilliseconds: 50
}

/** Opens the interface on a computer with these ports, and chooses Serial. */
async function chooseSerial(...ports: string[]): Promise<Page> {
  const page = await openReady()
  await page.evaluate((ports) => void (window.fake.ports = ports), ports)
  await page.getByLabel(kind).selectOption('Serial')
  await expect.poll(async () => (await calls(page, 'listPorts')).length).toBeGreaterThan(0)
  return page
}

function choice(page: Page, name: string): Locator {
  return page.getByRole('combobox', { name, exact: true })
}

function status(page: Page, words: string): Locator {
  return page.getByRole('status').filter({ hasText: words })
}

/** From the list of ports, where Enter opens the list. */
async function pressConnect(page: Page): Promise<void> {
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await hasFocus(page.getByRole('button', { name: 'Connect', exact: true }))).toBe(true)
  await page.keyboard.press('Enter')
}

function hasFocus(field: Locator): Promise<boolean> {
  return field.evaluate((element) => element === document.activeElement)
}

function connect(page: Page): Promise<void> {
  return page.getByRole('button', { name: 'Connect', exact: true }).click()
}

/** Opens the interface with a session on COM3. */
async function openSerial(controlLines?: ControlLines): Promise<Page> {
  const page = await chooseSerial('COM3')
  await connect(page)
  await change(page, { state: 'connecting' })
  await change(page, {
    state: 'connected',
    protection: { kind: 'localSerial' },
    canBreak: true,
    controlLines
  })
  await expectFocus(page, TERMINAL)
  return page
}

async function endWith(page: Page, reason: EndReason, portGroup?: PortGroup): Promise<void> {
  await change(page, { state: 'ended', reason, signInMethods: [], portGroup })
}

function opened(page: Page): Promise<unknown[][]> {
  return calls(page, 'open')
}

test('the only port is chosen, and the usual settings go with it, from the keyboard', async () => {
  const page = await openReady()
  await page.evaluate(() => void (window.fake.ports = ['COM3']))
  await expectFocus(page, 'Address')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => choice(page, 'Port').inputValue()).toBe('COM3')
  await page.keyboard.press('Tab')
  await expect.poll(() => hasFocus(choice(page, 'Port'))).toBe(true)
  await pressConnect(page)

  await expect
    .poll(() => opened(page))
    .toEqual([['open', 'COM3', expect.anything(), 'serial', usual]])
})

test('the user chooses among several ports, and none is chosen for them', async () => {
  const page = await chooseSerial('COM3', 'COM4')
  const port = choice(page, 'Port')
  await expect
    .poll(() => port.locator('option').allTextContents())
    .toEqual(['Choose a port', 'COM3', 'COM4', 'Other…'])

  await connect(page)
  expect(await opened(page)).toEqual([])

  await port.selectOption('COM4')
  await connect(page)
  await expect.poll(async () => (await opened(page))[0]?.[1]).toBe('COM4')
})

test('refreshing finds an adapter that was just plugged in, and says so', async () => {
  const page = await chooseSerial()
  await status(page, 'No serial port found').waitFor()

  await page.evaluate(() => void (window.fake.ports = ['/dev/ttyUSB0']))
  await page.getByRole('button', { name: 'Refresh' }).click()

  await status(page, '1 port found').waitFor()
  await expect.poll(() => choice(page, 'Port').inputValue()).toBe('/dev/ttyUSB0')
})

test('refreshing keeps the port that the user chose', async () => {
  const page = await chooseSerial('COM3', 'COM4')
  await choice(page, 'Port').selectOption('COM4')

  await page.evaluate(() => void (window.fake.ports = ['COM3', 'COM4', 'COM5']))
  await page.getByRole('button', { name: 'Refresh' }).click()

  await status(page, '3 ports found').waitFor()
  expect(await choice(page, 'Port').inputValue()).toBe('COM4')
})

test('a port that is not there is corrected right away', async () => {
  const page = await chooseSerial('COM3')
  await choice(page, 'Port').selectOption('Other…')
  await page.getByLabel('Name of the port').fill('COM33')
  await page.keyboard.press('Enter')

  await endWith(page, 'portNotFound')

  await expect.poll(() => hasFocus(page.getByLabel('Name of the port'))).toBe(true)
  await page.keyboard.type('COM4')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await opened(page))[1]?.[1]).toBe('COM4')
})

test('says when Thirl cannot look for ports, and a name can still be typed', async () => {
  const page = await openReady((fake) => (fake.ports = undefined))
  await page.getByLabel(kind).selectOption('Serial')

  await status(page, 'could not look for serial ports').waitFor()
  await page.getByLabel('Name of the port').fill('/dev/ttyS4')
  await page.keyboard.press('Enter')

  await expect.poll(async () => (await opened(page))[0]?.[1]).toBe('/dev/ttyS4')
})

test('a port that is not on the list can be typed', async () => {
  const page = await chooseSerial('COM3', 'COM4')
  await choice(page, 'Port').selectOption('Other…')
  // On the way it is also the name of a port on the list.
  await page.getByLabel('Name of the port').click()
  await page.keyboard.type('COM31')
  await page.keyboard.press('Enter')

  await expect.poll(async () => (await opened(page))[0]?.[1]).toBe('COM31')
})

test('every setting can be changed, and the summary says how the line is used', async () => {
  const page = await chooseSerial('COM3')
  await page.getByText('9600 8N1').click()
  await choice(page, 'Baud rate').selectOption('115200')
  await page.getByLabel('Data bits').selectOption('7')
  await page.getByLabel('Parity').selectOption('Even')
  await page.getByLabel('Stop bits').selectOption('2')
  await page.getByLabel('Flow control').selectOption('XON/XOFF')
  await page.getByLabel('DTR on').uncheck()
  await page.getByLabel('RTS on').uncheck()
  await page.getByLabel('Wait after each pasted line').fill('200')
  await page
    .getByText('115200 7E2, XON/XOFF, DTR off, RTS off, 200 ms after each pasted line')
    .waitFor()
  await connect(page)

  await expect
    .poll(async () => (await opened(page))[0]?.[4])
    .toEqual({
      baudRate: 115200,
      dataBits: 7,
      parity: 'even',
      stopBits: 2,
      flowControl: 'xonXoff',
      dtr: false,
      rts: false,
      pasteWaitMilliseconds: 200
    })
})

test('RTS is not offered while flow control uses it', async () => {
  const page = await chooseSerial('COM3')
  await page.getByText('9600 8N1').click()
  await page.getByLabel('Flow control').selectOption('RTS/CTS')

  expect(await page.getByLabel('RTS on').count()).toBe(0)
  expect(await page.getByLabel('DTR on').isChecked()).toBe(true)
})

test('any other baud rate can be typed, and not nothing', async () => {
  const page = await chooseSerial('COM3')
  await page.getByText('9600 8N1').click()
  await choice(page, 'Baud rate').selectOption('Other…')
  await page.getByLabel('Other baud rate').fill('')
  // The field that needs the user must not stay out of sight.
  await page.getByText('Line settings').click()
  await connect(page)
  await expectFocus(page, 'Other baud rate')
  expect(await opened(page)).toEqual([])

  await page.keyboard.type('74x880')
  await page.keyboard.press('Enter')

  await expect.poll(async () => (await opened(page))[0]?.[4]).toEqual({ ...usual, baudRate: 74880 })
})

test('an address does not become a port, or a port an address', async () => {
  const page = await openSerial()
  await endWith(page, 'closedByUser')
  await page.getByLabel(kind).selectOption('SSH')

  expect(await page.getByLabel('Address').inputValue()).toBe('')
})

test('a session is marked as a local serial link, and not as unencrypted', async () => {
  const page = await openSerial()

  await page.getByText('Local serial link', { exact: true }).waitFor()
  expect(await tabs(page)).toEqual(['COM3, connected'])
  await page.keyboard.press('Control+Shift+B')
  await expect.poll(() => calls(page, 'sendBreak')).toHaveLength(1)
})

test('DTR and RTS are switched while connected', async () => {
  const page = await openSerial({ dtr: true, rts: false })
  const dtr = page.getByRole('button', { name: 'DTR' })
  const rts = page.getByRole('button', { name: 'RTS' })
  expect(await dtr.getAttribute('aria-pressed')).toBe('true')
  expect(await rts.getAttribute('aria-pressed')).toBe('false')

  await dtr.focus()
  await page.keyboard.press('Space')
  await rts.click()

  await expect.poll(() => dtr.getAttribute('aria-pressed')).toBe('false')
  await expect.poll(() => rts.getAttribute('aria-pressed')).toBe('true')
  expect(await calls(page, 'setControlLine')).toEqual([
    ['setControlLine', 'session-1', 'dtr', false],
    ['setControlLine', 'session-1', 'rts', true]
  ])
})

test('a control line that the port does not switch stays as it was, and that is said', async () => {
  const page = await openSerial({ dtr: true })
  expect(await page.getByRole('button', { name: 'RTS' }).count()).toBe(0)
  await page.evaluate(() => void (window.fake.refusal = 1002))

  await page.getByRole('button', { name: 'DTR' }).click()

  await page.getByText('Could not switch DTR.').waitFor()
  const pressed = await page.getByRole('button', { name: 'DTR' }).getAttribute('aria-pressed')
  expect(pressed).toBe('true')
})

test('a port without control lines has no buttons for them', async () => {
  const page = await openSerial()

  expect(await page.getByRole('button', { name: /^(DTR|RTS)$/ }).count()).toBe(0)
})

test.each<[EndReason, string]>([
  ['portNotFound', 'no serial port called COM3'],
  ['portInUse', 'Another program or another session in Thirl may have it open'],
  ['settingsRefused', 'does not take these settings'],
  ['noPermission', 'no permission to use COM3'],
  ['failed', 'Could not open COM3']
])('says why a port did not open: %s', async (reason, words) => {
  const page = await chooseSerial('COM3')
  await connect(page)
  await change(page, { state: 'connecting' })

  await endWith(page, reason)

  await page.getByRole('alert').getByText(words).waitFor()
  expect(await choice(page, 'Port').inputValue()).toBe('COM3')
  expect(await page.getByText('sudo').count()).toBe(0)
})

test('an adapter that is unplugged offers Reconnect with the same settings', async () => {
  const page = await chooseSerial('COM3')
  await page.getByText('9600 8N1').click()
  await choice(page, 'Baud rate').selectOption('115200')
  await connect(page)
  await change(page, {
    state: 'connected',
    protection: { kind: 'localSerial' },
    canBreak: true
  })
  await page.evaluate(() => window.fake.endOutput())
  await endWith(page, 'deviceRemoved')

  await page.getByRole('alert').getByText('COM3 is gone').waitFor()
  await page.getByRole('button', { name: 'Reconnect' }).click()

  await expect.poll(() => opened(page)).toHaveLength(2)
  const [first, second] = await opened(page)
  expect(second?.[1]).toBe(first?.[1])
  expect(second?.[4]).toEqual({ ...usual, baudRate: 115200 })
})

test('a new pane offers the same port with the same settings', async () => {
  const page = await chooseSerial('COM3', 'COM4')
  await choice(page, 'Port').selectOption('COM4')
  await page.getByText('9600 8N1').click()
  await page.getByLabel('Stop bits').selectOption('2')
  await connect(page)
  await change(page, { state: 'connected', protection: { kind: 'localSerial' }, canBreak: true })
  await expectFocus(page, TERMINAL)

  await page.keyboard.press('Control+Shift+D')
  await expect.poll(() => hasFocus(choice(page, 'Port'))).toBe(true)
  await pressConnect(page)

  await expect.poll(() => opened(page)).toHaveLength(2)
  const [first, second] = await opened(page)
  expect(second?.[1]).toBe('COM4')
  expect(second?.[4]).toEqual(first?.[4])
})

const dialout: PortGroup = { name: 'dialout', isOnlyInSystemFile: false, hasUser: false }
const add = 'sudo usermod -aG dialout $USER'
const addGroup = "grep '^dialout:' /usr/lib/group | sudo tee -a /etc/group"

test.each<[string, PortGroup, string]>([
  ['most systems', dialout, add],
  ['atomic systems', { ...dialout, isOnlyInSystemFile: true }, `${addGroup}\n${add}`]
])('shows and copies the commands for permission on %s', async (_, group, commands) => {
  const page = await chooseSerial('/dev/ttyUSB0')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await connect(page)
  await endWith(page, 'noPermission', group)

  const help = page.getByRole('region', { name: 'Get permission' })
  await help.getByText('log out and back in').waitFor()
  expect(await help.locator('pre').textContent()).toBe(commands)

  await help.getByRole('button', { name: 'Copy' }).focus()
  await page.keyboard.press('Enter')

  await status(page, 'Copied').waitFor()
  // Windows ends each line of the clipboard in its own way.
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied.replaceAll('\r\n', '\n')).toBe(commands)
  expect(await hasFocus(help.getByRole('button', { name: 'Copy' }))).toBe(true)
})

test('a user who is already in the group only has to log in again', async () => {
  const page = await chooseSerial('/dev/ttyUSB0')
  await connect(page)
  await endWith(page, 'noPermission', { ...dialout, hasUser: true })

  const help = page.getByRole('region', { name: 'Get permission' })
  await help.getByText('Log out and back in').waitFor()
  expect(await help.locator('pre').count()).toBe(0)
})

test('the commands also show when a session cannot be opened again', async () => {
  const page = await openSerial()
  await page.evaluate(() => window.fake.endOutput())
  await endWith(page, 'deviceRemoved')
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(() => opened(page)).toHaveLength(2)

  await endWith(page, 'noPermission', dialout)

  await page.getByRole('region', { name: 'Get permission' }).getByText(add).waitFor()
})

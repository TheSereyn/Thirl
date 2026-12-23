import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import type { Fake } from '../../../../test/fakeApi'
import { openInterface } from '../../../../test/interface'
import type { SessionStatus } from '../../../shared/session'

const hostKey = { type: 'ssh-ed25519', fingerprint: 'SHA256:abcdefghijklmnopqrstuvwxyz0123456789' }

function change(page: Page, status: SessionStatus): Promise<void> {
  return page.evaluate((status) => window.fake.changeSession(status), status)
}

function calls(page: Page, name: string): Promise<unknown[][]> {
  return page.evaluate((name) => window.fake.calls.filter((call) => call[0] === name), name)
}

/** What the terminal shows. The tests run without WebGL, so xterm.js draws with elements. */
function screen(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector('.xterm-rows')?.textContent ?? '')
}

/** Opens the interface and waits until it can connect. */
async function openReady(prepare?: (fake: Fake) => void): Promise<Page> {
  const page = await openInterface(prepare)
  await page.getByText('Ready to connect').waitFor()
  return page
}

/** Makes the engine refuse the next address. */
function refuseNext(page: Page, code: number): Promise<void> {
  return page.evaluate((code) => {
    window.fake.opened = { ok: false, code }
  }, code)
}

async function expectFocus(page: Page, label: string): Promise<void> {
  await expect
    .poll(() => page.getByLabel(label).evaluate((box) => box === document.activeElement))
    .toBe(true)
}

async function connect(page: Page): Promise<void> {
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connecting' })
  await change(page, { state: 'awaitingHostKey', hostKey })
}

/** Opens the interface with a session that has a shell. */
async function openConnected(): Promise<Page> {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })
  return page
}

/** The rows of the terminal that hold something. */
async function rows(page: Page): Promise<string[]> {
  const texts = await page.locator('.xterm-rows > div').allInnerTexts()
  return texts.map((text) => text.replaceAll('\u00a0', ' ').trimEnd()).filter(Boolean)
}

function isFocused(element: Element): boolean {
  return element === document.activeElement
}

test('opens ready for an address, and connects on Enter with the size of the terminal', async () => {
  const page = await openReady()
  const address = page.getByRole('textbox', { name: 'Address' })
  await expect.poll(() => address.evaluate((box) => box === document.activeElement)).toBe(true)
  expect(await address.getAttribute('placeholder')).toBe('Connect to user@host')

  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')

  await page.getByRole('status').getByText('Connecting to deploy@web-01').waitFor()
  const [[, sent, size]] = await calls(page, 'open')
  expect(sent).toBe('deploy@web-01')
  expect(size).toEqual({ columns: expect.any(Number), rows: expect.any(Number) })
})

test('shows the host’s key, and connects without a mouse once it is accepted', async () => {
  const page = await openReady()
  await connect(page)

  const prompt = page.getByRole('dialog', { name: 'Is this the right host?' })
  await prompt.getByText('deploy@web-01').waitFor()
  await prompt.getByText('ssh-ed25519').waitFor()
  await prompt.getByText(hostKey.fingerprint).waitFor()
  // The Enter that sent the address must not accept the key as well.
  expect(await prompt.evaluate((dialog) => dialog === document.activeElement)).toBe(true)

  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')

  expect(await calls(page, 'answerHostKey')).toEqual([['answerHostKey', 'session-1', 'trust']])
})

test('names the command that shows the fingerprint on the host', async () => {
  const page = await openReady()
  await connect(page)

  const command = 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'
  await page.getByRole('dialog').getByText(command).waitFor()
})

test('connects once without trusting the host', async () => {
  const page = await openReady()
  await connect(page)

  await page.getByRole('button', { name: 'Connect once' }).click()

  expect(await calls(page, 'answerHostKey')).toEqual([['answerHostKey', 'session-1', 'once']])
})

const changed: SessionStatus = {
  state: 'hostKeyChanged',
  hostKey: { type: 'ssh-ed25519', fingerprint: `SHA256:offered${'x'.repeat(36)}` },
  trustedKeys: [{ type: 'ssh-rsa', fingerprint: `SHA256:trusted${'x'.repeat(36)}` }]
}

test('blocks a changed key, and shows both fingerprints', async () => {
  const page = await openReady()
  await connect(page)

  await change(page, changed)

  const warning = page.getByRole('alertdialog', { name: 'Blocked' })
  await warning.getByText('SHA256:trusted').waitFor()
  await warning.getByText('SHA256:offered').waitFor()
  await warning.getByText('Nothing was sent, including your password').waitFor()
  expect(await warning.evaluate((dialog) => dialog === document.activeElement)).toBe(true)
})

test.each(['Enter', 'Escape'])('%s keeps a changed key blocked, at both steps', async (key) => {
  const page = await openReady()
  await connect(page)
  await change(page, changed)
  await page.getByRole('alertdialog', { name: 'Blocked' }).waitFor()

  // The first button is the default.
  await page.keyboard.press('Tab')
  await page.keyboard.press(key)
  await change(page, changed)
  await page.getByRole('button', { name: 'Replace the key…' }).click()
  await page.getByRole('alertdialog', { name: 'Replace' }).waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.press(key)

  const blocked = ['answerHostKey', 'session-1', 'cancel']
  expect(await calls(page, 'answerHostKey')).toEqual([blocked, blocked])
})

test('replaces a changed key only after a second confirmation, from the keyboard', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, changed)
  await page.getByRole('alertdialog', { name: 'Blocked' }).waitFor()

  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const second = page.getByRole('alertdialog', { name: 'Replace the key you trusted?' })
  await second.waitFor()
  expect(await calls(page, 'answerHostKey')).toEqual([])
  expect(await second.evaluate((dialog) => dialog === document.activeElement)).toBe(true)

  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  expect(await calls(page, 'answerHostKey')).toEqual([['answerHostKey', 'session-1', 'replace']])
})

test('a double click does not replace a changed key', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, changed)

  await page.getByRole('button', { name: 'Replace the key…' }).dblclick()

  await page.getByRole('alertdialog', { name: 'Replace' }).waitFor()
  expect(await calls(page, 'answerHostKey')).toEqual([])
})

test('says when the trusted hosts cannot be used', async () => {
  const page = await openReady()
  await connect(page)

  await change(page, { state: 'ended', reason: 'trustedHostsUnavailable', signInMethods: [] })

  await page.getByRole('alert').getByText('cannot read or save the hosts you trust').waitFor()
})

test('Escape cancels at the host’s key', async () => {
  const page = await openReady()
  await connect(page)
  await page.getByRole('dialog').waitFor()

  await page.keyboard.press('Escape')

  expect(await calls(page, 'answerHostKey')).toEqual([['answerHostKey', 'session-1', 'cancel']])
})

test('sends the password from a masked field, and does not keep it', async () => {
  const page = await openReady()
  await connect(page)

  await change(page, { state: 'awaitingPassword', again: false })
  const field = page.getByLabel('Password for deploy@web-01')
  await field.waitFor()
  expect(await field.getAttribute('type')).toBe('password')
  await page.keyboard.type('s3cret')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => calls(page, 'answerPassword'))
    .toEqual([['answerPassword', 'session-1', 's3cret']])
  await change(page, { state: 'connecting' })
  await page.getByRole('status').getByText('Connecting').waitFor()
  expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain('s3cret')
  expect(await page.locator('input[type=password]').count()).toBe(0)

  await change(page, { state: 'awaitingPassword', again: false })
  expect(await field.inputValue()).toBe('')
})

test('shows a character that was split between two batches', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })

  await page.evaluate(() => window.fake.print([0x3c, 0xc3]))
  await page.evaluate(() => window.fake.print([0xa9, 0x3e]))

  await expect.poll(() => screen(page)).toContain('<é>')
})

test('sends keys to the host, and tells it when the window changes size', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })
  await page.getByRole('status').getByText('Connected to deploy@web-01').waitFor()

  await page.keyboard.type('ls é')
  await page.keyboard.press('Control+C')
  await expect
    .poll(async () => (await calls(page, 'write')).map((call) => call[2]).join(''))
    .toBe('ls é\x03')

  const before = (await calls(page, 'resize')).length
  await page.setViewportSize({ width: 700, height: 400 })
  await expect.poll(async () => (await calls(page, 'resize')).length).toBeGreaterThan(before)
})

test('says so when a session ends, and keeps its output on screen', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })
  await page.evaluate(() => window.fake.print('last words'))

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.evaluate(() => window.fake.endOutput())

  await page.getByRole('alert').getByText('deploy@web-01 closed the connection').waitFor()
  await expect.poll(() => screen(page)).toContain('last words')
  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
  // Not on the button, so that what the user was typing does not press it.
  await expect
    .poll(() => page.getByRole('form', { name: 'Session ended' }).evaluate(isFocused))
    .toBe(true)
  await page.keyboard.type('ls -l ')
  expect(await calls(page, 'open')).toHaveLength(1)
})

test.each([
  ['failed', 'Check the port'],
  ['nameNotFound', 'Could not find deploy@web-01'],
  ['refused', 'refused the connection'],
  ['noAnswer', 'did not answer'],
  ['noSharedAlgorithm', 'offers only old encryption'],
  ['signInFailed', 'allows no more attempts']
] as const)('announces a connection that ends with %s', async (reason, words) => {
  const page = await openReady()
  await connect(page)

  await change(page, { state: 'ended', reason, signInMethods: [] })

  await page.getByRole('alert').getByText(words).waitFor()
  expect(await page.getByLabel('Address').inputValue()).toBe('deploy@web-01')
  await expectFocus(page, 'Address')
})

test.each([
  [1004, 'not the name or the address of a host'],
  [1005, 'That port can’t be right'],
  [1006, 'That username can’t be right']
])('announces why an address is refused, and returns to it (%i)', async (code, words) => {
  const page = await openReady()
  await refuseNext(page, code)

  await page.keyboard.type('wrong')
  await page.keyboard.press('Enter')

  await page.getByRole('alert').getByText(words).waitFor()
  expect(await page.getByLabel('Address').inputValue()).toBe('wrong')
  await expectFocus(page, 'Address')
})

test.each([
  ['shellEnded', 'The shell on deploy@web-01 has ended'],
  ['connectionLost', 'connection to deploy@web-01 was lost'],
  ['engineStopped', 'its engine, stopped unexpectedly']
] as const)('says why a session with a shell ended with %s', async (reason, words) => {
  const page = await openConnected()

  await change(page, { state: 'ended', reason, signInMethods: [] })

  await page.getByRole('alert').getByText(words).waitFor()
})

test('Reconnect opens a new shell below the old output, without a mouse', async () => {
  const page = await openConnected()
  // A program that uses the whole screen, stopped in the middle of an escape sequence.
  await page.evaluate(() => window.fake.print('old output\r\nready> \x1b[?1049h\x1b[31mfull\x1b['))
  await change(page, { state: 'ended', reason: 'connectionLost', signInMethods: [] })
  await page.evaluate(() => window.fake.endOutput())
  await expect.poll(() => calls(page, 'close')).toHaveLength(1)
  await expect.poll(() => rows(page)).toEqual(['old output', 'ready>'])

  // Into the terminal and out of it again.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expectFocus(page, 'Terminal input')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')

  await expect.poll(() => calls(page, 'open')).toHaveLength(2)
  expect((await calls(page, 'open'))[1][1]).toBe('deploy@web-01')
  await change(page, { state: 'awaitingHostKey', hostKey })
  await page.getByRole('dialog', { name: 'Is this the right host?' }).waitFor()
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })
  await page.evaluate(() => window.fake.print('new output'))
  await expect.poll(() => rows(page)).toEqual(['old output', 'ready>', 'new output'])
})

test('a failed Reconnect keeps the old output, and can be tried again', async () => {
  const page = await openConnected()
  await page.evaluate(() => window.fake.print('old output'))
  await change(page, { state: 'ended', reason: 'connectionLost', signInMethods: [] })
  await page.evaluate(() => window.fake.endOutput())
  await expect.poll(() => calls(page, 'close')).toHaveLength(1)

  await page.getByRole('button', { name: 'Reconnect' }).click()
  await change(page, { state: 'ended', reason: 'noAnswer', signInMethods: [] })

  await page.getByRole('alert').getByText('did not answer').waitFor()
  expect(await rows(page)).toEqual(['old output'])
  expect(await page.getByRole('button', { name: 'Reconnect' }).isEnabled()).toBe(true)

  // Another address starts with an empty terminal.
  await page.getByLabel('Address').fill('deploy@web-02')
  await page.keyboard.press('Enter')
  await change(page, { state: 'ended', reason: 'noAnswer', signInMethods: [] })
  await page.getByRole('alert').getByText('deploy@web-02 did not answer').waitFor()
  expect(await page.getByRole('button', { name: 'Reconnect' }).count()).toBe(0)
})

test('waits with Reconnect until the engine is back, and says so when it does not come back', async () => {
  const page = await openConnected()
  await change(page, { state: 'ended', reason: 'engineStopped', signInMethods: [] })
  const reconnect = page.getByRole('button', { name: 'Reconnect' })

  await page.evaluate(() => window.fake.changeStatus({ state: 'starting' }))
  await expect.poll(() => reconnect.isEnabled()).toBe(false)
  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '1.0' }))
  await expect.poll(() => reconnect.isEnabled()).toBe(true)

  await page.evaluate(() => window.fake.changeStatus({ state: 'failed', reason: 'keeps-stopping' }))
  await page.getByRole('alert').getByText('engine keeps stopping').waitFor()
  expect(await reconnect.isEnabled()).toBe(false)
})

test('names what the host wants when Thirl cannot sign in', async () => {
  const page = await openReady()
  await connect(page)

  const signInMethods = ['publickey', 'gssapi-with-mic', 'gssapi-keyex', 'sm2-key@corp.example']
  await change(page, { state: 'ended', reason: 'noSupportedSignIn', signInMethods })

  await page
    .getByRole('alert')
    .getByText('asks for an SSH key or Kerberos or “sm2-key@corp.example”')
    .waitFor()
})

test('asks for the password again when it was wrong', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'awaitingPassword', again: false })
  await page.keyboard.type('wrong')

  // Without a step in between, which can be too short to see.
  await change(page, { state: 'awaitingPassword', again: true })

  await page.getByRole('alert').getByText('did not accept that password').waitFor()
  await expectFocus(page, 'Password for deploy@web-01')
  expect(await page.getByLabel('Password for deploy@web-01').inputValue()).toBe('')
})

test('asks what the host asks, in order, and masks only what the host does not show', async () => {
  const page = await openReady()
  await connect(page)

  await change(page, {
    state: 'awaitingAnswers',
    again: false,
    instruction: 'Use <b>your</b> app.\nThen wait.',
    questions: [
      { text: 'Device:', isVisible: true },
      { text: 'Code:', isVisible: false }
    ]
  })

  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByText('the words of deploy@web-01, not of Thirl').waitFor()
  await dialog.getByText('Use <b>your</b> app.').waitFor()
  await expectFocus(page, 'Device:')
  expect(await page.getByLabel('Device:').getAttribute('type')).toBe('text')
  expect(await page.getByLabel('Code:').getAttribute('type')).toBe('password')
  await page.keyboard.type('phone')
  await page.keyboard.press('Tab')
  await page.keyboard.type('246810')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => calls(page, 'answerQuestions'))
    .toEqual([['answerQuestions', 'session-1', ['phone', '246810']]])
  expect(await page.getByLabel('Code:').inputValue()).toBe('')
})

test('says so when the host refused the answers, and Escape gives up', async () => {
  const page = await openReady()
  await connect(page)

  const questions = [{ text: '', isVisible: false }]
  await change(page, { state: 'awaitingAnswers', again: true, instruction: '', questions })

  await page.getByRole('alert').getByText('did not accept that').waitFor()
  await expectFocus(page, 'Question 1 has no text')
  await page.keyboard.press('Escape')
  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

test('Enter held down since the last question does not answer the next', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'awaitingPassword', again: false })
  await expectFocus(page, 'Password for deploy@web-01')

  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')

  expect(await calls(page, 'answerPassword')).toHaveLength(1)
})

test('Cancel ends a session that the engine has not confirmed yet', async () => {
  const page = await openReady()
  const answer = await page.evaluateHandle(() => {
    let release = (): void => {}
    window.fake.beforeOpened = new Promise((resolve) => (release = resolve))
    return { release }
  })
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')

  await page.getByRole('button', { name: 'Cancel' }).click()
  await answer.evaluate(({ release }) => release())

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

test('asks for a missing username, and keeps the address', async () => {
  const page = await openReady()
  await refuseNext(page, 1007)
  await page.keyboard.type(' [::1]:2222 ')
  await page.keyboard.press('Enter')

  await page.getByRole('dialog', { name: 'Who signs in?' }).waitFor()
  await expectFocus(page, 'Username on [::1]:2222')
  await page.evaluate(() => (window.fake.opened = { ok: true, value: 'session-1' }))
  await page.keyboard.type('deploy')
  await page.keyboard.press('Enter')

  await page.getByRole('status').getByText('Connecting to deploy@[::1]:2222').waitFor()
  expect((await calls(page, 'open')).map((call) => call[1])).toEqual([
    '[::1]:2222',
    'deploy@[::1]:2222'
  ])
})

test('Escape at the username goes back to the address', async () => {
  const page = await openReady()
  await refuseNext(page, 1007)
  await page.keyboard.type('web-01')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Who signs in?' }).waitFor()

  await page.keyboard.press('Escape')

  await expectFocus(page, 'Address')
  expect(await page.getByLabel('Address').inputValue()).toBe('web-01')
})

test('cancels while it connects', async () => {
  const page = await openReady()
  await page.keyboard.type('deploy@web-01')
  await page.keyboard.press('Enter')
  await change(page, { state: 'connecting' })

  await page.getByRole('button', { name: 'Cancel' }).click()

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

test('ends the session on request', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })

  await page.getByRole('button', { name: 'End session' }).click()

  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
  await change(page, { state: 'ended', reason: 'closedByUser', signInMethods: [] })
  await page.getByRole('alert').getByText('You ended the session with deploy@web-01').waitFor()
})

test('says so when the output ends before the session does', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, { state: 'connected', keyExchange: 'mlkem768x25519-sha256' })
  await page.evaluate(() => window.fake.print('last words'))
  await page.evaluate(() => window.fake.endOutput())
  await expect.poll(() => screen(page)).toContain('last words')

  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })

  await page.getByRole('alert').getByText('deploy@web-01 closed the connection').waitFor()
  await expect.poll(() => calls(page, 'close')).toEqual([['close', 'session-1']])
})

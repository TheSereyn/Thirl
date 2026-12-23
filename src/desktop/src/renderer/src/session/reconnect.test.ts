import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  expectFocus,
  hostKey,
  keyExchange,
  openAnother,
  openConnected,
  print,
  rows,
  said,
  tabs,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

const NOTICE = 'Reconnecting'

function waiting(delayMilliseconds: number, attempt = 1): SessionStatus {
  return { state: 'waitingToReconnect', reason: 'connectionLost', attempt, delayMilliseconds }
}

/** Drops the connection of a session, whose shell has nothing more to say. */
async function drop(page: Page, id?: string): Promise<void> {
  await page.evaluate((id) => window.fake.endOutput(id), id)
  await change(page, waiting(8000), id)
}

test('counts down to the next attempt over the old output', async () => {
  const page = await openConnected()
  await print(page, 'old output')
  await drop(page)

  await page.getByText('Connection lost. Trying again in 8 seconds').waitFor()
  await page.getByText('Trying again in 7 seconds').waitFor()
  expect(await rows(page)).toEqual(['old output'])
  expect(await tabs(page)).toEqual(['deploy@web-01, reconnecting'])

  await change(page, { state: 'connecting' })
  await page.getByText('Connection lost. Trying again…').waitFor()
  await change(page, waiting(1000, 2))
  await page.getByText('Trying again in 1 second', { exact: false }).waitFor()
  expect(await rows(page)).toEqual(['old output'])
})

test('says it when the host closed the connection', async () => {
  const page = await openConnected()
  await change(page, {
    state: 'waitingToReconnect',
    reason: 'closedByHost',
    attempt: 1,
    delayMilliseconds: 1000
  })

  await page.getByText('deploy@web-01 closed the connection. Trying again in 1 second').waitFor()
})

test('Reconnect now and Stop trying work without a mouse, and keys meant for the shell press neither', async () => {
  const page = await openConnected()
  await drop(page)
  await expectFocus(page, NOTICE)
  await page.keyboard.type('ls ')
  await page.keyboard.press('Enter')
  expect(await calls(page, 'reconnectNow')).toEqual([])

  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'reconnectNow')).toEqual([['reconnectNow', 'session-1']])

  // There is no attempt to bring forward while one runs.
  await change(page, { state: 'connecting' })
  await page.getByText('Trying again…').waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'stopRetrying')).toEqual([['stopRetrying', 'session-1']])
  expect(await calls(page, 'reconnectNow')).toHaveLength(1)

  await change(page, { state: 'ended', reason: 'connectionLost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect', exact: true }).waitFor()
  await expectFocus(page, 'Session ended')
})

test('shows the old output to its end, and the new shell below it', async () => {
  const page = await openConnected()
  await print(page, 'old output\r\nready> \x1b[?1049h\x1b[31mfull\x1b[')
  await change(page, waiting(1000))
  await change(page, { state: 'connecting' })
  await change(page, { state: 'connected', keyExchange })
  // The old shell's last words arrive after the new one has started.
  await print(page, '?1049llate')
  await page.evaluate(() => window.fake.endOutput())
  await print(page, 'new output')

  await expect.poll(() => rows(page)).toEqual(['old output', 'ready> late', 'new output'])
  await expectFocus(page, TERMINAL)
  await page.keyboard.type('w')
  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-1', 'w']])
  // It is still the same session, so nothing let it go.
  expect(await calls(page, 'close')).toEqual([])
  expect(await calls(page, 'open')).toHaveLength(1)
})

test('drops more than once, and is released once all its output is on screen', async () => {
  const page = await openConnected()
  for (const text of ['one', 'two']) {
    await print(page, text)
    await drop(page)
    await change(page, { state: 'connecting' })
    await change(page, { state: 'connected', keyExchange })
  }
  await print(page, 'three')
  await change(page, { state: 'ended', reason: 'shellEnded', signInMethods: [] })
  expect(await calls(page, 'close')).toEqual([])

  await page.evaluate(() => window.fake.endOutput())

  await expect.poll(() => calls(page, 'close')).toHaveLength(1)
  expect(await rows(page)).toEqual(['one', 'two', 'three'])
})

test('keys meant for the shell do not end up in a prompt that follows a drop', async () => {
  const page = await openConnected()
  await drop(page)
  await change(page, { state: 'connecting' })
  await change(page, { state: 'awaitingPassword', again: false })
  const field = page.getByLabel('Password for deploy@web-01')
  await field.waitFor()
  await expect
    .poll(() => page.getByRole('dialog').evaluate((dialog) => dialog === document.activeElement))
    .toBe(true)

  await page.keyboard.press('Escape')
  await page.keyboard.type('rm -r old')
  await page.keyboard.press('Enter')
  expect(await field.inputValue()).toBe('')
  expect(await calls(page, 'answerPassword')).toEqual([])
  expect(await calls(page, 'close')).toEqual([])

  await page.keyboard.press('Tab')
  await page.keyboard.type('hunter2')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page, 'answerPassword')).toHaveLength(1)

  // Whoever got it wrong was typing a password, and not a command.
  await change(page, { state: 'awaitingPassword', again: true })
  await expect
    .poll(() => field.evaluate((element) => element === document.activeElement))
    .toBe(true)
})

test('keys meant for the shell do not answer a question of the host after a drop', async () => {
  const page = await openConnected()
  await drop(page)
  await change(page, {
    state: 'awaitingAnswers',
    again: false,
    instruction: '',
    questions: [{ text: 'Code:', isVisible: true }]
  })
  await page.getByLabel('Code:').waitFor()

  await page.keyboard.type('ls')
  await page.keyboard.press('Enter')

  expect(await page.getByLabel('Code:').inputValue()).toBe('')
  expect(await calls(page, 'answerQuestions')).toEqual([])
})

test('a prompt after a drop leaves the focus in the pane that the user works in', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  await drop(page, 'session-1')
  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')
  await expect
    .poll(() => tabs(page))
    .toEqual(['deploy@web-01, needs you', 'deploy@web-02, connected'])

  await page.keyboard.type('w')

  await expect.poll(() => calls(page, 'write')).toEqual([['write', 'session-2', 'w']])
})

test('a screen reader hears that any session drops, connects again and needs the user', async () => {
  const page = await openConnected()
  await openAnother(page, 'deploy@web-02')
  const last = async (): Promise<string | undefined> => (await said(page)).at(-1)
  // There is a pause between news, so that many drops make no flood.
  const toSay = { timeout: 5000 }

  for (const [id, address] of [
    ['session-1', 'deploy@web-01'],
    ['session-2', 'deploy@web-02']
  ] as const) {
    await drop(page, id)
    await expect.poll(last, toSay).toBe(`Lost the connection to ${address}. Trying again.`)
    // Not at every attempt.
    await change(page, { state: 'connecting' }, id)
    await change(page, waiting(2000, 2), id)
    expect(await last()).toBe(`Lost the connection to ${address}. Trying again.`)
    await change(page, { state: 'connected', keyExchange }, id)
    await expect.poll(last, toSay).toBe(`Connected to ${address} again.`)
  }

  // One that drops again so soon goes on with its count.
  await page.evaluate(() => window.fake.endOutput('session-1'))
  await change(page, waiting(2000, 2), 'session-1')
  await expect.poll(last, toSay).toBe('Lost the connection to deploy@web-01. Trying again.')
  await change(page, { state: 'awaitingPassword', again: false }, 'session-1')
  await expect.poll(last, toSay).toBe('deploy@web-01 needs you.')
}, 40_000)

test('a changed key after a drop is shown like any other', async () => {
  const page = await openConnected()
  await drop(page)
  await change(page, { state: 'hostKeyChanged', hostKey, trustedKeys: [hostKey] })

  await page.getByRole('alertdialog').waitFor()
})

test('says so when it gave up', async () => {
  const page = await openConnected()
  await drop(page)
  await change(page, { state: 'ended', reason: 'gaveUp', signInMethods: [] })

  await page.getByRole('alert').getByText('could not connect again within 10 minutes').waitFor()
})

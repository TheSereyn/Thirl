import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import type { Fake } from '../../../../test/fakeApi'
import {
  calls,
  change,
  connected,
  expectFocus,
  openReady,
  TERMINAL
} from '../../../../test/session'

const accepted = { ...connected, canSavePassword: true }
const box = { name: 'Save password' }
const asked = { state: 'awaitingPassword', again: false } as const

/** Opens the interface with the host Core, which has no saved password, and connects to it. */
async function openCore(prepare?: (fake: Fake) => void): Promise<Page> {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }]
  })
  if (prepare) await page.evaluate(prepare as () => void)
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  return page
}

/** Types a password for Core, to save it, and lets the host accept that. */
async function signIn(page: Page): Promise<void> {
  await change(page, asked)
  await page.getByRole('checkbox', box).check()
  await page.getByLabel('Password for admin@switch-1').fill('s3cret')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => calls(page, 'answerPassword'))
    .toEqual([['answerPassword', 'session-1', 's3cret', 'save']])
  await change(page, accepted)
}

test('a typed password is saved after the host accepted it, and used the next time', async () => {
  const page = await openCore(() => (window.fake.vault = 'open'))
  await change(page, asked)
  expect(await page.getByRole('checkbox', box).isChecked()).toBe(false)
  await signIn(page)

  await expect
    .poll(() => calls(page, 'saveTypedPassword'))
    .toEqual([['saveTypedPassword', 'session-1', 'a']])
  await expectFocus(page, TERMINAL)
  expect(await page.getByRole('dialog').count()).toBe(0)
  await change(page, { state: 'ended', reason: 'shellEnded', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect
    .poll(async () => (await calls(page, 'open')).at(-1))
    .toEqual(['open', 'admin@switch-1', expect.anything(), 'ssh', 'password-1'])
})

test('nothing is saved without the tick, or before the host accepted the password', async () => {
  const page = await openCore(() => (window.fake.vault = 'open'))
  await change(page, asked)
  await page.getByRole('checkbox', box).check()
  await page.getByLabel('Password for admin@switch-1').fill('wrong')
  await page.keyboard.press('Enter')
  await change(page, { state: 'awaitingPassword', again: true })
  // As the user left it, because it is still the same sign-in.
  await expect.poll(() => page.getByRole('checkbox', box).isChecked()).toBe(true)
  expect(await calls(page, 'saveTypedPassword')).toEqual([])

  await page.getByRole('checkbox', box).uncheck()
  await page.getByLabel('Password for admin@switch-1').fill('s3cret')
  await page.keyboard.press('Enter')
  await change(page, connected)
  await expectFocus(page, TERMINAL)
  expect(await calls(page, 'saveTypedPassword')).toEqual([])
})

test('the vault is made after the sign-in, and then the password is saved', async () => {
  const page = await openCore()
  await signIn(page)
  const prompt = page.getByRole('dialog', { name: 'Save the password?' })
  await prompt.getByText('Nobody can recover it').waitFor()
  await expectFocus(page, 'Master password')
  await page.keyboard.type('correct horse battery')
  await prompt.getByLabel('Master password again').fill('correct horse battery')
  await page.keyboard.press('Enter')

  await expect.poll(() => prompt.count()).toBe(0)
  expect(await calls(page, 'createVault')).toEqual([['createVault', 'correct horse battery']])
  // Only the last one, because the vault was not there for any before it.
  await expect.poll(async () => (await calls(page, 'saveTypedPassword')).length).toBe(1)
  await expectFocus(page, TERMINAL)
})

test.each(['click', 'Escape'])(
  'without the vault, the session goes on and Thirl says that nothing was saved: %s',
  async (how) => {
    const page = await openCore(() => {
      window.fake.vault = 'closed'
      window.fake.vaultRefusal = 1024
    })
    await signIn(page)
    const prompt = page.getByRole('dialog', { name: 'Save the password?' })
    await expectFocus(page, 'Master password')
    await page.keyboard.type('wrong')
    await page.keyboard.press('Enter')
    await expect
      .poll(() => prompt.getByRole('alert').innerText())
      .toContain('not the master password')

    const decline = prompt.getByRole('button', { name: 'Don’t save' })
    await (how === 'click' ? decline.click() : page.keyboard.press(how))

    const notice = page.getByRole('form', { name: 'Password' })
    await expect.poll(() => notice.innerText()).toContain('The password was not saved.')
    await expectFocus(page, TERMINAL)
    expect(await calls(page, 'forgetTypedPassword')).toEqual([['forgetTypedPassword', 'session-1']])
    expect(await calls(page, 'saveTypedPassword')).toEqual([])
    expect(await calls(page, 'close')).toEqual([])
    await notice.getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => notice.count()).toBe(0)
    await expectFocus(page, TERMINAL)
  }
)

test('a wrong code keeps the wish to save the password', async () => {
  const page = await openCore(() => (window.fake.vault = 'open'))
  const ask = (text: string, again: boolean, canSavePassword?: boolean): Promise<void> => {
    const questions = [{ text, isVisible: false }]
    const more = { instruction: '', questions, canSavePassword }
    return change(page, { state: 'awaitingAnswers', again, ...more })
  }
  await ask('Password:', false, true)
  await page.getByRole('checkbox', box).check()
  await page.keyboard.press('Enter')
  await ask('Code:', false)
  await page.getByLabel('Code:').fill('1')
  await page.keyboard.press('Enter')
  await ask('Password:', true, true)
  await expect.poll(() => page.getByRole('checkbox', box).isChecked()).toBe(true)
})

test('the box stays after a typing mistake when the saved password is missing', async () => {
  const page = await openCore()
  await page.evaluate(() => (window.fake.vault = 'open'))
  await change(page, { ...asked, savedPassword: 'missing' })
  await page.getByRole('checkbox', box).waitFor()
  await page.keyboard.press('Enter')
  await change(page, { state: 'awaitingPassword', again: true })
  await page.getByRole('alert').waitFor()
  expect(await page.getByRole('checkbox', box).isChecked()).toBe(false)
})

test('says that nothing was saved when the session ends first, or the password has expired', async () => {
  const page = await openCore()
  await signIn(page)
  await expectFocus(page, 'Master password')
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  const notice = page.getByRole('form', { name: 'Password' })
  await expect.poll(() => notice.innerText()).toContain('The password was not saved.')

  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  await change(page, asked)
  await page.getByRole('checkbox', box).check()
  await page.keyboard.press('Enter')
  await expect.poll(() => notice.count()).toBe(0)
  // The engine has nothing to save, because the host asked for a new password.
  await change(page, connected)
  await expect.poll(() => notice.innerText()).toContain('The password was not saved.')
  expect(await calls(page, 'saveTypedPassword')).toEqual([])
})

test('a vault that another copy of Thirl made meanwhile is unlocked', async () => {
  const page = await openCore()
  await signIn(page)
  const prompt = page.getByRole('dialog', { name: 'Save the password?' })
  await prompt.getByLabel('Master password', { exact: true }).fill('correct horse battery')
  await prompt.getByLabel('Master password again').fill('correct horse battery')
  await page.evaluate(() => {
    window.fake.vault = 'closed'
    window.fake.vaultRefusal = 1020
  })
  await page.keyboard.press('Enter')
  await prompt.getByRole('button', { name: 'Unlock and save' }).waitFor()
  await page.evaluate(() => (window.fake.vaultRefusal = undefined))
  await prompt.getByLabel('Master password').fill('correct horse battery')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page, 'saveTypedPassword')).length).toBe(1)
})

test('says why a password was not saved', async () => {
  const page = await openCore(() => {
    window.fake.vault = 'open'
    window.fake.hostRefusal = 1029
  })
  await signIn(page)

  await expect
    .poll(() => page.getByRole('form', { name: 'Password' }).innerText())
    .toContain('The password was not saved. The vault is full.')
})

test('the box shows only for a host without a saved password, and for a question that asks for one', async () => {
  const page = await openCore()
  const questions = [{ text: 'Password:', isVisible: false }]
  const question = { state: 'awaitingAnswers', again: false, instruction: '', questions } as const
  await change(page, question)
  await page.getByText('Password:').waitFor()
  expect(await page.getByRole('checkbox', box).count()).toBe(0)

  await change(page, { ...question, canSavePassword: true })
  await page.getByRole('checkbox', box).check()
  await page.getByLabel('Password:').fill('s3cret')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => calls(page, 'answerQuestions'))
    .toEqual([['answerQuestions', 'session-1', ['s3cret'], 'save']])

  await page.evaluate(() => (window.fake.vault = 'open'))
  await change(page, accepted)
  await expect.poll(async () => (await calls(page, 'saveTypedPassword')).length).toBe(1)
  await change(page, asked)
  await page.getByLabel('Password for admin@switch-1').waitFor()
  expect(await page.getByRole('checkbox', box).count()).toBe(0)
  await change(page, { ...asked, savedPassword: 'missing' })
  await page.getByRole('checkbox', box).waitFor()
})

test('a session of no saved host does not offer to save a password', async () => {
  const page = await openReady()
  await page.getByRole('textbox', { name: 'Address' }).fill('admin@switch-9')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, asked)
  await expectFocus(page, 'Password for admin@switch-9')
  expect(await page.getByRole('checkbox', box).count()).toBe(0)
})

const refused = {
  state: 'awaitingPassword',
  again: true,
  savedPassword: 'refused',
  refusedPassword: { id: 'p1', name: 'Lab' }
} as const

/** Connects to Core, which refuses the saved password Lab. */
async function connectAndRefuse(page: Page): Promise<void> {
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, refused)
  await page.getByRole('alert').filter({ hasText: 'saved password “Lab”' }).waitFor()
}

test('a refused password that one host uses is updated once the host accepted the typed one', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'open'
    fake.hosts = [
      { id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '', passwordId: 'p1' }
    ]
  })
  await connectAndRefuse(page)
  const update = page.getByRole('checkbox', {
    name: 'Update the saved password “Lab”',
    exact: true
  })
  expect(await update.isChecked()).toBe(false)
  await update.check()
  expect(await page.getByLabel('Update it for').count()).toBe(0)
  await page.getByLabel('Password for admin@switch-1').fill('wrong')
  await page.keyboard.press('Enter')

  // Still named, and still wanted, after a typing mistake.
  await change(page, {
    state: 'awaitingPassword',
    again: true,
    refusedPassword: { id: 'p1', name: 'Lab' }
  })
  await page.getByRole('alert').filter({ hasText: 'did not accept that password' }).waitFor()
  expect(await update.isChecked()).toBe(true)
  expect(await calls(page, 'saveTypedPassword')).toEqual([])
  await page.getByLabel('Password for admin@switch-1').fill('new')
  await page.keyboard.press('Enter')
  await change(page, accepted)

  await expect
    .poll(() => calls(page, 'saveTypedPassword'))
    .toEqual([['saveTypedPassword', 'session-1', 'a', 'forAll']])
})

test.each([
  ['All 3 hosts', ['forAll']],
  ['This host only', []]
])('a refused password that several hosts use is updated for: %s', async (choice, sent) => {
  const page = await openReady((fake) => {
    fake.vault = 'open'
    const host = { kind: 'ssh', notes: '', passwordId: 'p1' } as const
    fake.hosts = [
      { ...host, id: 'a', name: 'Core', address: 'admin@switch-1' },
      { ...host, id: 'b', name: 'Edge', address: 'admin@switch-2' },
      { ...host, id: 'c', name: 'Lab', address: 'admin@switch-3' }
    ]
  })
  await connectAndRefuse(page)
  await page
    .getByRole('checkbox', { name: 'Update the saved password “Lab”, which 3 hosts use' })
    .check()
  await page.getByLabel('Update it for').selectOption(choice)
  await page.getByLabel('Password for admin@switch-1').fill('new')
  await page.keyboard.press('Enter')
  await change(page, accepted)

  await expect
    .poll(() => calls(page, 'saveTypedPassword'))
    .toEqual([['saveTypedPassword', 'session-1', 'a', ...sent]])
})

test('a refused password that the host no longer uses is not updated, but the typed one can be saved', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'open'
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' }]
  })
  await connectAndRefuse(page)

  await page.getByRole('checkbox', { name: 'Save password' }).check()

  expect(await page.getByRole('checkbox', { name: /^Update/ }).count()).toBe(0)
})

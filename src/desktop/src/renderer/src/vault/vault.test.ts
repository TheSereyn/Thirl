import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, change, connected, expectFocus, openReady } from '../../../../test/session'

const core = { name: 'Core', kind: 'ssh', address: 'admin@switch-1', notes: '' } as const

async function pick(page: Page, name: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

/** Opens the interface with the host Core, whose password is saved, and connects to it. */
async function openWithSaved(): Promise<Page> {
  const page = await openReady((fake) => {
    fake.vault = 'closed'
    fake.hosts = [
      {
        id: 'a',
        name: 'Core',
        kind: 'ssh',
        address: 'admin@switch-1',
        notes: '',
        passwordId: 'p1'
      }
    ]
  })
  await page.locator('[data-row="a"]').click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  return page
}

test('the first saved password makes a vault, with a master password that nobody can recover', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByLabel('Name (optional)').fill('Core')
  const password = form.getByRole('combobox', { name: 'Password' })
  expect(await password.locator('option').allInnerTexts()).toEqual([
    'Ask each time',
    'Save a password'
  ])
  expect(await password.inputValue()).toBe('ask')
  await password.selectOption('Save a password')
  await form.getByText('Nobody can recover it').waitFor()

  await form.getByLabel('New password').fill('s3cret')
  await form.getByLabel('Master password', { exact: true }).fill('correct horse battery')
  await form.getByLabel('Master password again').fill('correct horse batterY')
  const save = form.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  // The browser says that they are not the same.
  await expectFocus(page, 'Master password again')
  expect(await calls(page, 'createVault')).toEqual([])
  for (const field of await form.locator('input[type=password]').all()) {
    expect(await field.evaluate((input) => input.closest('label') !== null)).toBe(true)
  }

  // Correcting the first of the two counts as well.
  await form.getByLabel('Master password', { exact: true }).fill('correct horse batterY')
  await save.click()

  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'createVault')).toEqual([['createVault', 'correct horse batterY']])
  expect(await calls(page, 'addHost')).toEqual([['addHost', core, 's3cret']])

  await page.locator('[data-row="host-1"]').click()
  await expect
    .poll(() => calls(page, 'open'))
    .toEqual([['open', 'admin@switch-1', expect.anything(), 'ssh', 'password-1']])
})

test('a closed vault is unlocked to save another password, and a wrong master password loses nothing', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'closed'
    fake.vaultRefusal = 1024
  })
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByLabel('Name (optional)').fill('Core')
  await form.getByRole('combobox', { name: 'Password' }).selectOption('Save a password')
  await form.getByLabel('New password').fill('s3cret')
  expect(await form.getByLabel('Master password again').count()).toBe(0)
  await form.getByLabel('Master password').fill('wrong')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => form.getByRole('alert').innerText())
    .toContain('That is not the master password')
  await expectFocus(page, 'Master password')
  expect(await calls(page, 'addHost')).toEqual([])

  await page.evaluate(() => (window.fake.vaultRefusal = undefined))
  await form.getByLabel('Master password').fill('right')
  await page.keyboard.press('Enter')
  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'unlockVault')).toEqual([
    ['unlockVault', 'wrong'],
    ['unlockVault', 'right']
  ])
  expect(await calls(page, 'addHost')).toEqual([['addHost', core, 's3cret']])
})

test('a damaged vault is reported, and the host is not saved', async () => {
  const page = await openReady((fake) => (fake.vault = 'damaged'))
  await page.evaluate(() => (window.fake.hostRefusal = 1021))
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByRole('combobox', { name: 'Password' }).selectOption('Save a password')
  // Before anybody types a password for nothing.
  await expect
    .poll(() => form.getByRole('alert').innerText())
    .toContain('Thirl leaves the file as it is')
  await form.getByLabel('New password').fill('s3cret')
  await page.keyboard.press('Enter')

  await expect.poll(() => form.getByRole('alert').count()).toBe(2)
  expect(await calls(page, 'createVault')).toEqual([])
})

test('a vault that another copy of Thirl made meanwhile is unlocked, and not made', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByRole('combobox', { name: 'Password' }).selectOption('Save a password')
  await form.getByLabel('New password').fill('s3cret')
  await form.getByLabel('Master password', { exact: true }).fill('correct horse battery')
  await form.getByLabel('Master password again').fill('correct horse battery')
  await page.evaluate(() => {
    window.fake.vault = 'closed'
    window.fake.vaultRefusal = 1020
  })
  await page.keyboard.press('Enter')

  await form.getByRole('group', { name: 'Unlock your saved passwords' }).waitFor()
  await page.evaluate(() => (window.fake.vaultRefusal = undefined))
  await form.getByLabel('Master password').fill('the one of the other copy')
  await page.keyboard.press('Enter')
  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'unlockVault')).toEqual([['unlockVault', 'the one of the other copy']])
})

test('only an SSH host has a password to save', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  const password = form.getByRole('combobox', { name: 'Password' })
  await password.waitFor()
  await form.getByLabel('Kind of session').selectOption('Telnet')
  expect(await password.count()).toBe(0)
})

test('an edit keeps the saved password or goes back to asking, and never shows it', async () => {
  const page = await openWithSaved()
  await change(page, connected)
  await pick(page, 'Core', 'Edit')
  const form = page.getByRole('dialog', { name: 'Edit host' })
  const password = form.getByRole('combobox', { name: 'Password' })
  expect(await password.locator('option:checked').innerText()).toBe('Use the saved password')
  expect(await form.locator('input[type=password]').count()).toBe(0)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => form.count()).toBe(0)

  await pick(page, 'Core', 'Edit')
  await password.selectOption('Ask each time')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => form.count()).toBe(0)

  expect(await calls(page, 'changeHost')).toEqual([
    ['changeHost', 'a', { ...core, passwordId: 'p1' }],
    ['changeHost', 'a', core]
  ])
  // The session goes on, without a question.
  expect(await page.getByRole('dialog').count()).toBe(0)

  // Its next one asks.
  await page.evaluate(() => window.fake.endOutput())
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(2)
  expect((await calls(page, 'open')).map((call) => call.length)).toEqual([5, 4])
})

test('asks for the master password when a session needs it, again when it was wrong', async () => {
  const page = await openWithSaved()
  await page.evaluate(() => (window.fake.vaultRefusal = 1024))
  await change(page, { state: 'awaitingUnlock' })
  const prompt = page.getByRole('dialog', { name: 'Unlock your saved passwords' })
  await prompt.getByText('The password for admin@switch-1 is saved.').waitFor()
  await expectFocus(page, 'Master password')
  expect(await prompt.getByLabel('Master password').getAttribute('type')).toBe('password')
  await page.keyboard.type('wrong')
  await page.keyboard.press('Enter')

  await expect
    .poll(() => prompt.getByRole('alert').innerText())
    .toContain('That is not the master password')
  await expectFocus(page, 'Master password')
  expect(await prompt.getByLabel('Master password').inputValue()).toBe('')
  expect(await calls(page, 'unlockVault')).toEqual([['unlockVault', 'wrong']])
})

/** Opens the form for a new host with an address, and what to do about its password. */
async function openForm(page: Page, choice: string): Promise<Locator> {
  await page.getByRole('button', { name: 'Add host' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin@switch-1')
  await form.getByLabel('Name (optional)').fill('Core')
  await form.getByRole('combobox', { name: 'Password', exact: true }).selectOption(choice)
  return form
}

const lab = { id: 'p1', name: 'Lab', wasRefused: false }
const site = { id: 'p2', name: 'Site', wasRefused: true }

test('a host can use a password that is saved already', async () => {
  const page = await openReady((fake) => (fake.vault = 'open'))
  await page.evaluate((passwords) => (window.fake.passwords = passwords), [lab, site])
  const form = await openForm(page, 'Choose a saved password')
  const which = form.getByRole('combobox', { name: 'Saved password' })
  expect(await which.locator('option').allInnerTexts()).toEqual([
    'Choose one',
    'Lab',
    'Site (refused by a host)'
  ])

  // Not before one is chosen.
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expectFocus(page, 'Saved password')
  expect(await calls(page, 'addHost')).toEqual([])

  await which.selectOption('Lab')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'addHost')).toEqual([['addHost', { ...core, passwordId: 'p1' }]])
})

test('the names of the saved passwords show once the vault is unlocked', async () => {
  const page = await openReady((fake) => (fake.vault = 'closed'))
  await page.evaluate((passwords) => (window.fake.passwords = passwords), [lab])
  await page.evaluate(() => (window.fake.vaultRefusal = 1024))
  const form = await openForm(page, 'Choose a saved password')
  expect(await form.getByRole('button', { name: 'Save', exact: true }).count()).toBe(0)
  await form.getByLabel('Master password').fill('wrong')
  await form.getByRole('button', { name: 'Unlock' }).click()
  await expect
    .poll(() => form.getByRole('alert').innerText())
    .toContain('That is not the master password')

  await page.evaluate(() => (window.fake.vaultRefusal = undefined))
  await form.getByLabel('Master password').fill('right')
  await page.keyboard.press('Enter')

  // The form stays, for the choice.
  await expectFocus(page, 'Saved password')
  await form.getByRole('combobox', { name: 'Saved password' }).selectOption('Lab')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'addHost')).toEqual([['addHost', { ...core, passwordId: 'p1' }]])
})

test('a new password can have a name, but not that of another one', async () => {
  const page = await openReady((fake) => (fake.vault = 'open'))
  const form = await openForm(page, 'Save a password')
  await form.getByLabel('New password').fill('s3cret')
  await form.getByLabel('Name of the password (optional)').fill(' Lab ')
  await page.evaluate(() => (window.fake.hostRefusal = 1030))
  await page.keyboard.press('Enter')

  await expect.poll(() => form.getByRole('alert').innerText()).toContain('has this name')
  await expectFocus(page, 'Name of the password (optional)')
  // What was typed is still there.
  await page.evaluate(() => (window.fake.hostRefusal = undefined))
  await form.getByLabel('Name of the password (optional)').fill('Site')
  await page.keyboard.press('Enter')
  await expect.poll(() => form.count()).toBe(0)
  expect(await calls(page, 'addHost')).toEqual([
    ['addHost', core, 's3cret', 'Lab'],
    ['addHost', core, 's3cret', 'Site']
  ])
})

test('nobody without saved passwords is offered to choose one', async () => {
  const page = await openReady()
  const form = await openForm(page, 'Ask each time')
  const options = form.getByRole('combobox', { name: 'Password', exact: true }).locator('option')
  expect(await options.allInnerTexts()).toEqual(['Ask each time', 'Save a password'])
})

test.each([
  [true, false, ['“Lab” to admin@switch-1 before']],
  [false, true, ['did not accept the saved password “Lab”']],
  [true, true, ['“Lab” to admin@switch-1 before', 'did not accept the saved password “Lab”']]
])('asks before it sends a saved password: %s, %s', async (isOtherHost, wasRefused, texts) => {
  const page = await openWithSaved()
  await change(page, {
    state: 'awaitingSavedPassword',
    question: { name: 'Lab', host: 'switch-1:22', isOtherHost, wasRefused }
  })
  const prompt = page.getByRole('dialog', { name: 'Send the saved password to this host?' })
  for (const text of texts) await prompt.getByText(text).waitFor()
  expect(await prompt.getByRole('paragraph').count()).toBe(texts.length)
  await page.getByRole('tab', { name: /needs you/ }).waitFor()

  // Nothing that was typed before the question answers it.
  await page.keyboard.press('Enter')
  expect(await calls(page, 'useSavedPassword')).toEqual([])
  await prompt.getByRole('button', { name: /^Send it/ }).click()
  await expect
    .poll(() => calls(page, 'useSavedPassword'))
    .toEqual([['useSavedPassword', 'session-1']])
  expect(await calls(page, 'skipSavedPassword')).toEqual([])
})

test('the user can type the password instead of sending the saved one', async () => {
  const page = await openWithSaved()
  await change(page, {
    state: 'awaitingSavedPassword',
    question: { name: 'Lab', host: 'switch-1:22', isOtherHost: true, wasRefused: false }
  })
  await page.getByRole('button', { name: 'Type the host’s password instead' }).click()

  await expect
    .poll(() => calls(page, 'skipSavedPassword'))
    .toEqual([['skipSavedPassword', 'session-1']])
  expect(await calls(page, 'useSavedPassword')).toEqual([])
})

test.each(['click', 'Escape'])(
  'the user can type the password of the host instead: %s',
  async (how) => {
    const page = await openWithSaved()
    await change(page, { state: 'awaitingUnlock' })
    const instead = page.getByRole('button', { name: 'Type the host’s password instead' })
    await expectFocus(page, 'Master password')
    await (how === 'click' ? instead.click() : page.keyboard.press(how))
    await expect
      .poll(() => calls(page, 'skipSavedPassword'))
      .toEqual([['skipSavedPassword', 'session-1']])

    await change(page, { state: 'awaitingPassword', again: false, savedPassword: 'closed' })
    await expectFocus(page, 'Password for admin@switch-1')
    expect(await page.getByRole('alert').count()).toBe(0)
  }
)

test.each([
  ['refused', true, 'The host did not accept the saved password'],
  ['missing', false, 'is not in the vault'],
  ['unavailable', false, 'could not use the saved password']
] as const)('says why the saved password did not do: %s', async (savedPassword, again, text) => {
  const page = await openWithSaved()
  await change(page, { state: 'awaitingPassword', again, savedPassword })

  await expect
    .poll(() => page.getByRole('alert').allInnerTexts())
    .toEqual([expect.stringContaining(text)])

  const questions = [{ text: 'Password:', isVisible: false }]
  await change(page, { state: 'awaitingAnswers', again, savedPassword, instruction: '', questions })
  await page.getByText('Password:').waitFor()
  await expect
    .poll(() => page.getByRole('alert').allInnerTexts())
    .toEqual([expect.stringContaining(text)])
})

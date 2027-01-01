import type { Locator, Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { calls, openReady } from '../../../../test/session'
import type { Fake } from '../../../../test/fakeApi'

/** Runs in the page: Lab is used by two hosts, and Office by none. */
function fill(fake: Fake): void {
  const host = { kind: 'ssh', notes: '', passwordId: 'p1' } as const
  fake.vault = 'open'
  fake.passwords = [
    { id: 'p2', name: 'Office', wasRefused: false },
    { id: 'p1', name: 'Lab', wasRefused: true }
  ]
  fake.hosts = [
    { ...host, id: 'a', name: 'Core', address: 'admin@switch-1' },
    { ...host, id: 'b', name: '', address: 'admin@switch-2' },
    { ...host, id: 'c', name: 'Edge', address: 'admin@switch-3', passwordId: undefined }
  ]
}

async function focused(one: Locator): Promise<void> {
  await expect
    .poll(() => one.evaluateAll((all) => all.includes(document.activeElement as HTMLElement)))
    .toBe(true)
}

async function openPasswords(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Settings' }).click()
  return page.getByRole('region', { name: 'Saved passwords' })
}

test('the settings list the saved passwords by name, with the hosts that use each one', async () => {
  const section = await openPasswords(await openReady(fill))
  const rows = section.getByRole('listitem')

  await expect.poll(() => rows.count()).toBe(2)
  expect(await rows.nth(0).textContent()).toContain('Lab (refused by a host)')
  expect(await rows.nth(0).textContent()).toContain('Used by Core, admin@switch-2')
  expect(await rows.nth(1).textContent()).toContain('Office')
})

test('the settings keep the saved passwords that no host uses apart, to clean them up', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  const unused = section.getByRole('list', { name: 'Not used by any host (1)' })
  await unused.getByRole('listitem').filter({ hasText: 'Office' }).waitFor()
  expect(await unused.getByRole('listitem').count()).toBe(1)

  await unused.getByRole('button', { name: 'Delete Office' }).click()
  await section.getByRole('form', { name: /No host uses it/ }).waitFor()
  await section.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => unused.count()).toBe(0)

  expect(await section.getByRole('listitem').count()).toBe(1)
  expect(await section.textContent()).not.toContain('Not used')
})

test('no saved password counts as unused while the hosts are not known', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'open'
    fake.passwords = [{ id: 'p1', name: 'Lab', wasRefused: false }]
    fake.areHostsDamaged = true
  })
  const section = await openPasswords(page)
  await section.getByRole('listitem').filter({ hasText: 'Lab' }).waitFor()
  expect(await section.textContent()).not.toContain('Not used')
})

test('a saved password that many hosts use shows them only on demand', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'open'
    fake.passwords = [{ id: 'p1', name: 'Lab', wasRefused: false }]
    fake.hosts = Array.from({ length: 6 }, (_, number) => ({
      id: `h${number}`,
      name: `Host ${number}`,
      kind: 'ssh' as const,
      address: 'admin@switch-1',
      notes: '',
      passwordId: 'p1'
    }))
  })
  const section = await openPasswords(page)

  await section.getByText('Used by 6 hosts').waitFor()
  expect(await section.getByText('Host 5').isVisible()).toBe(false)
  await section.getByText('Used by 6 hosts').click()
  expect(await section.getByText('Host 5').isVisible()).toBe(true)
})

test('a saved password can be renamed, and the focus goes back to its button', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Rename Lab' }).click()
  const field = section.getByLabel('New name')
  await focused(field)
  expect(await field.inputValue()).toBe('Lab')
  await page.keyboard.type('Rack')
  await page.keyboard.press('Enter')

  await focused(section.getByRole('button', { name: 'Rename Rack' }))
  expect(await calls(page, 'renamePassword')).toEqual([['renamePassword', 'p1', 'Rack']])
})

test('a name that another one has is refused, and stays to be corrected', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Rename Lab' }).click()
  await page.evaluate(() => (window.fake.vaultRefusal = 1030))
  await section.getByLabel('New name').fill('office')
  await page.keyboard.press('Enter')

  await section.getByRole('alert').filter({ hasText: 'Another saved password' }).waitFor()
  await focused(section.getByLabel('New name'))
  expect(await section.getByLabel('New name').inputValue()).toBe('office')
})

test('a saved password can be replaced, and the page keeps no copy', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Replace Lab' }).click()
  await section.getByText('It counts for all 2 hosts.').waitFor()
  const field = section.getByLabel('New password')
  expect(await field.getAttribute('type')).toBe('password')
  await page.evaluate(() => (window.fake.vaultRefusal = 1023))
  await field.fill('n3w')
  await page.keyboard.press('Enter')
  await section.getByRole('alert').filter({ hasText: 'could not read or save' }).waitFor()
  expect(await field.inputValue()).toBe('')

  await page.evaluate(() => (window.fake.vaultRefusal = undefined))
  await field.fill('n3w')
  await page.keyboard.press('Enter')

  await expect.poll(() => field.count()).toBe(0)
  expect((await calls(page, 'replacePassword')).at(-1)).toEqual(['replacePassword', 'p1', 'n3w'])
  expect(await section.textContent()).not.toContain('refused')
})

test('deleting a saved password says how many hosts use it, and asks first', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Delete Lab' }).click()
  const question = section.getByRole('form', { name: /^Delete Lab\?/ })
  expect(await question.textContent()).toContain(
    '2 hosts use it, and then ask for the password each time.'
  )
  await focused(question.getByRole('button', { name: 'Keep' }))
  await page.keyboard.press('Enter')
  await focused(section.getByRole('button', { name: 'Delete Lab' }))
  expect(await calls(page, 'deletePassword')).toEqual([])

  await page.keyboard.press('Enter')
  await question.getByRole('button', { name: 'Delete' }).click()

  await expect.poll(() => section.getByRole('listitem').count()).toBe(1)
  await focused(section.getByRole('heading'))
  expect(await page.evaluate(() => window.fake.hosts.map((host) => host.passwordId))).toEqual([
    undefined,
    undefined,
    undefined
  ])
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('[data-row="a"]').click()
  await expect
    .poll(() => calls(page, 'open'))
    .toEqual([['open', 'admin@switch-1', expect.anything(), 'ssh']])
})

test('a saved password that was deleted goes from the list, also when the hosts could not be changed', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Delete Lab' }).click()
  await page.evaluate(() => (window.fake.hostRefusal = 1011))

  await section.getByRole('button', { name: 'Delete', exact: true }).click()

  await expect.poll(() => section.getByRole('listitem').count()).toBe(1)
  await page.getByText('The list of hosts could not be changed').waitFor({ state: 'attached' })
})

test('a closed vault asks for the master password before it lists anything', async () => {
  const page = await openReady((fake) => {
    fake.vault = 'closed'
    fake.passwords = [{ id: 'p1', name: 'Lab', wasRefused: false }]
  })
  const section = await openPasswords(page)
  expect(await section.getByLabel('Master password').count()).toBe(0)
  await section.getByRole('button', { name: 'Unlock to see them' }).click()
  await focused(section.getByLabel('Master password'))
  await page.keyboard.type('correct horse')
  await page.keyboard.press('Enter')

  await expect.poll(() => section.getByRole('listitem').count()).toBe(1)
  await focused(section.getByRole('heading'))
  expect(await calls(page, 'unlockVault')).toEqual([['unlockVault', 'correct horse']])
})

test.each([
  ['none', 'There are none.'],
  ['damaged', 'is damaged']
] as const)('says so when the vault is %s', async (state, text) => {
  const page = await openReady()
  await page.evaluate((state) => (window.fake.vault = state), state)
  const section = await openPasswords(page)

  await section.getByText(text).waitFor()
  expect(await section.getByRole('button').count()).toBe(0)
})

test('nothing counts as deleted when the engine did not answer', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Delete Lab' }).click()
  await page.evaluate(() => (window.fake.vaultRefusal = -1))
  const remove = section.getByRole('button', { name: 'Delete', exact: true })

  await remove.click()

  await section.getByRole('alert').filter({ hasText: 'could not save the change' }).waitFor()
  await focused(remove)
  expect(await section.getByRole('listitem').count()).toBe(2)
})

test('nothing is deleted when more hosts use it than the user was told', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Delete Lab' }).click()
  await page.evaluate(() => {
    window.fake.hosts = window.fake.hosts.map((host) => ({ ...host, passwordId: 'p1' }))
  })

  await section.getByRole('button', { name: 'Delete', exact: true }).click()

  await section.getByRole('alert').filter({ hasText: 'nothing was deleted' }).waitFor()
  await section.getByText('3 hosts use it').waitFor()
  expect(await calls(page, 'deletePassword')).toEqual([])
})

test('a saved password that another copy of Thirl deleted goes from the list', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Rename Lab' }).click()
  await page.evaluate(() => {
    window.fake.passwords = window.fake.passwords.filter(({ id }) => id !== 'p1')
    window.fake.vaultRefusal = 1031
  })
  await section.getByLabel('New name').fill('Rack')
  await page.keyboard.press('Enter')

  await expect.poll(() => section.getByRole('listitem').count()).toBe(1)
  await focused(section.getByRole('heading'))
  await page.getByText('Lab is no longer in the vault.').waitFor({ state: 'attached' })
})

test('the list is not there while the engine is not', async () => {
  const page = await openReady(fill)
  const section = await openPasswords(page)
  await expect.poll(() => section.getByRole('listitem').count()).toBe(2)

  await page.evaluate(() => window.fake.changeStatus({ state: 'starting' }))

  await section.getByText('The engine is not running.').waitFor()
  expect(await section.getByRole('button').count()).toBe(0)
})

async function openChange(page: Page): Promise<Locator> {
  const section = await openPasswords(page)
  await section.getByRole('button', { name: 'Change the master password' }).click()
  await focused(section.getByLabel('Current master password'))
  return section
}

async function change(section: Locator, page: Page, again = 'staple battery'): Promise<void> {
  await section.getByLabel('Current master password').fill('correct horse')
  await section.getByLabel('New master password', { exact: true }).fill('staple battery')
  await section.getByLabel('New master password again').fill(again)
  await page.keyboard.press('Enter')
}

test.each(['open', 'closed'] as const)(
  'the master password can be changed while the vault is %s, and old copies keep the old one',
  async (state) => {
    const page = await openReady()
    await page.evaluate((state) => (window.fake.vault = state), state)
    const section = await openChange(page)
    await section.getByText('Older copies of the vault file').waitFor()

    await change(section, page)

    await section
      .getByRole('status')
      .filter({
        hasText: 'is changed. Older copies of the vault file still open with the old one.'
      })
      .waitFor()
    expect(await section.getByLabel('Current master password').count()).toBe(0)
    await section.getByText('There are none.').waitFor()
    await focused(section.getByRole('button', { name: 'Change the master password' }))
    expect(await calls(page, 'changeMasterPassword')).toEqual([
      ['changeMasterPassword', 'correct horse', 'staple battery']
    ])
  }
)

test('a new master password has to be typed twice in the same way', async () => {
  const page = await openReady(fill)
  const section = await openChange(page)

  await change(section, page, 'staple batteri')

  await focused(section.getByLabel('New master password again'))
  expect(await calls(page, 'changeMasterPassword')).toEqual([])
})

test('a wrong current master password changes nothing, and the page keeps no copy', async () => {
  const page = await openReady(fill)
  const section = await openChange(page)
  await page.evaluate(() => (window.fake.vaultRefusal = 1024))

  await change(section, page)

  await section.getByRole('alert').filter({ hasText: 'not the master password' }).waitFor()
  const current = section.getByLabel('Current master password')
  await focused(current)
  expect(await current.getAttribute('aria-invalid')).toBe('true')
  for (const field of await section.locator('input').all()) {
    expect(await field.inputValue()).toBe('')
  }
  await section.getByRole('button', { name: 'Cancel' }).click()
  await focused(section.getByRole('button', { name: 'Change the master password' }))
})

test('the settings stay open until the user knows what became of the master password', async () => {
  const page = await openReady(fill)
  const section = await openChange(page)
  await page.evaluate(() => {
    const { changeMasterPassword } = window.api.vault
    window.api.vault.changeMasterPassword = async (...typed) => {
      await new Promise((resolve) => Object.assign(window, { finish: resolve }))
      return changeMasterPassword(...typed)
    }
  })
  await change(section, page)
  await section.getByText('Changing the master password…').waitFor()

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  expect(await section.isVisible()).toBe(true)
  await page.evaluate(() => Reflect.get(window, 'finish')())

  await section.getByText('The master password is changed.').waitFor()
  await page.keyboard.press('Escape')
  await expect.poll(() => section.count()).toBe(0)
})

test.each([
  [1025, 'needs at least 12 characters', 'New master password'],
  [-1, 'Try the new one first', 'Current master password']
])('refusal %i says what is wrong, at the right field', async (code, text, label) => {
  const page = await openReady(fill)
  const section = await openChange(page)
  await page.evaluate((code) => (window.fake.vaultRefusal = code), code)

  await change(section, page)

  await section.getByRole('alert').filter({ hasText: text }).waitFor()
  await focused(section.getByLabel(label, { exact: true }))
  const current = section.getByLabel('Current master password')
  expect(await current.getAttribute('aria-invalid')).toBe('false')
})

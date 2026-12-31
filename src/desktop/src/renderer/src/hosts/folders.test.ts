import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import type { SavedHost } from '../../../shared/hosts'
import { calls, expectFocus, openReady } from '../../../../test/session'

function openWithFolders(): Promise<Page> {
  return openReady((fake) => {
    const telnet = (name: string, folderId?: string): SavedHost => {
      const address = `${name}.example.com`
      return { id: name, name, kind: 'telnet', address, notes: '', folderId }
    }
    fake.folders = [
      { id: 'rack-10', name: 'Rack 10', parentId: 'site' },
      { id: 'rack-2', name: 'rack 2', parentId: 'site' },
      { id: 'site', name: 'Site' },
      { id: 'lab', name: 'Lab' }
    ]
    fake.hosts = [
      telnet('spare'),
      telnet('switch-10', 'rack-2'),
      telnet('switch-9', 'rack-2'),
      telnet('router', 'site')
    ]
  })
}

/** The first line of each row, from top to bottom, with a dash for each folder around it. */
function listed(page: Page): Promise<string[]> {
  return page
    .getByRole('list', { name: 'Saved hosts', exact: true })
    .locator('[data-row]')
    .evaluateAll((rows) =>
      rows.map((row) => {
        let depth = -1
        for (let at = row.closest('ul'); at; at = at.parentElement!.closest('ul')) depth++
        return '- '.repeat(depth) + (row as HTMLElement).innerText.split('\n')[0]
      })
    )
}

function row(page: Page, id: string): ReturnType<Page['locator']> {
  return page.locator(`[data-row="${id}"]`)
}

/** Expects the focus on a row, or on the button for its menu. */
async function expectRow(page: Page, id: string): Promise<void> {
  const reached = page.locator('div:has(> :focus) > [data-row]')
  await expect.poll(() => reached.evaluateAll(([row]) => row?.getAttribute('data-row'))).toBe(id)
}

async function pick(page: Page, name: string, action: string): Promise<void> {
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

const everything = [
  'Lab',
  'Site',
  '- rack 2',
  '- - switch-9',
  '- - switch-10',
  '- Rack 10',
  '- router',
  'spare'
]

test('each place shows its folders and then its hosts, sorted as people sort', async () => {
  const page = await openWithFolders()

  await expect.poll(() => listed(page)).toEqual(everything)
  expect(await row(page, 'site').innerText()).toContain('3 hosts')
  expect(await row(page, 'lab').innerText()).toContain('no hosts')
})

test('a folder closes and opens with a click, and with the arrows', async () => {
  const page = await openWithFolders()
  await row(page, 'site').click()
  await expect.poll(() => listed(page)).toEqual(['Lab', 'Site', 'spare'])
  expect(await row(page, 'site').getAttribute('aria-expanded')).toBe('false')

  await page.keyboard.press('ArrowRight')
  await expect.poll(() => listed(page)).toEqual(everything)
  await page.keyboard.press('ArrowDown')
  await expectRow(page, 'rack-2')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => listed(page)).toHaveLength(6)
  await page.keyboard.press('ArrowDown')
  await expectRow(page, 'rack-10')
})

test('the user makes a folder, one inside it, and adds a host there', async () => {
  const page = await openReady()
  await page.getByRole('button', { name: 'New folder' }).click()
  await expectFocus(page, 'Name')
  await page.keyboard.type(' Site ')
  await page.keyboard.press('Enter')
  await expect.poll(() => listed(page)).toEqual(['Site'])

  await pick(page, 'Site', 'New folder here')
  await page.getByRole('dialog').getByText('In Site').waitFor()
  await page.keyboard.type('Rack 4')
  await page.keyboard.press('Enter')
  await expect.poll(() => listed(page)).toEqual(['Site', '- Rack 4'])
  expect(await calls(page, 'addFolder')).toEqual([
    ['addFolder', 'Site', undefined],
    ['addFolder', 'Rack 4', 'folder-1']
  ])

  await pick(page, 'Rack 4', 'Add host here')
  const form = page.getByRole('dialog', { name: 'Add host' })
  const folder = form.getByLabel('Folder')
  expect(await folder.locator('option').allInnerTexts()).toEqual(['None', 'Site', 'Site / Rack 4'])
  expect(await folder.inputValue()).toBe('folder-2')
  await form.getByLabel('Address').fill('switch-1.example.com')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => listed(page)).toEqual(['Site', '- Rack 4', '- - switch-1.example.com'])
})

test('a host moves to another folder, and out of all folders', async () => {
  const page = await openWithFolders()
  await row(page, 'lab').click()
  await pick(page, 'router', 'Edit')
  await page.getByLabel('Folder').selectOption('Lab')
  await page.getByRole('button', { name: 'Save' }).click()
  // A folder that was closed opens, so that the host does not disappear.
  await expect.poll(async () => (await listed(page)).slice(0, 2)).toEqual(['Lab', '- router'])
  await expectRow(page, 'router')

  await pick(page, 'router', 'Edit')
  await page.getByLabel('Folder').selectOption('None')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await listed(page)).slice(-2)).toEqual(['router', 'spare'])
  const [, last] = await calls(page, 'changeHost')
  expect(last[2]).not.toHaveProperty('folderId')
})

test('a folder gets another name, and keeps the old one when the new one is taken', async () => {
  const page = await openWithFolders()
  await pick(page, 'Lab', 'Rename')
  const name = page.getByRole('dialog', { name: 'Rename folder' }).getByLabel('Name')
  expect(await name.inputValue()).toBe('Lab')
  await name.fill('  ')
  await page.keyboard.press('Enter')
  expect(await calls(page, 'renameFolder')).toEqual([])

  await page.evaluate(() => (window.fake.hostRefusal = 1013))
  await name.fill('site')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByText('already a folder with this name').waitFor()
  expect(await name.getAttribute('aria-invalid')).toBe('true')

  await page.evaluate(() => (window.fake.hostRefusal = undefined))
  await name.fill('Workshop')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await listed(page)).at(-2)).toBe('Workshop')
  await expectRow(page, 'lab')
})

test('a folder moves into another one with all that is in it, and back to the top, by keyboard', async () => {
  const page = await openWithFolders()
  await row(page, 'lab').click()
  await row(page, 'site').press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Move' }).press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Move Site' })
  await expectFocus(page, 'Move to')
  const place = dialog.getByLabel('Move to')
  expect(await place.locator('option').allInnerTexts()).toEqual([
    'Top level',
    'Lab',
    'Site',
    'Site / rack 2',
    'Site / Rack 10'
  ])
  await page.keyboard.type('Lab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  // The folder that was closed opens, so that the other one does not disappear.
  await expect
    .poll(() => listed(page))
    .toEqual([
      'Lab',
      '- Site',
      '- - rack 2',
      '- - - switch-9',
      '- - - switch-10',
      '- - Rack 10',
      '- - router',
      'spare'
    ])
  await expectRow(page, 'site')

  await pick(page, 'Site', 'Move')
  expect(await place.inputValue()).toBe('lab')
  await place.selectOption('Top level')
  await dialog.getByRole('button', { name: 'Move' }).click()
  await expect.poll(() => listed(page)).toEqual(everything)
  expect(await calls(page, 'moveFolder')).toEqual([
    ['moveFolder', 'site', 'lab'],
    ['moveFolder', 'site', undefined]
  ])
})

test.each([
  [1017, 'cannot move into itself'],
  [1013, 'already a folder with this name'],
  [1014, 'at most 10 levels']
])('refusal %i of a move says why at the place', async (code, reason) => {
  const page = await openWithFolders()
  await page.evaluate((code) => (window.fake.hostRefusal = code), code)
  await pick(page, 'Site', 'Move')
  const place = page.getByLabel('Move to')
  await place.selectOption('Site / rack 2')
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click()

  await page.getByRole('dialog').getByRole('alert').getByText(reason).waitFor()
  expect(await place.getAttribute('aria-invalid')).toBe('true')
  expect(await place.inputValue()).toBe('rack-2')
  await page.keyboard.press('Escape')
  await expect.poll(() => listed(page)).toEqual(everything)
})

test('a move that cannot be saved does not blame the place', async () => {
  const page = await openWithFolders()
  await page.evaluate(() => (window.fake.hostRefusal = 1011))
  await pick(page, 'Site', 'Move')
  const place = page.getByLabel('Move to')
  await place.selectOption('Lab')
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click()

  await page.getByRole('dialog').getByText('could not save the list').waitFor()
  expect(await place.getAttribute('aria-invalid')).toBe('false')
})

test('a folder stays where it is when the place for it has gone in the meantime', async () => {
  const page = await openWithFolders()
  await pick(page, 'rack 2', 'Move')
  const place = page.getByLabel('Move to')
  await place.selectOption('Lab')
  await page.evaluate(() => {
    window.fake.folders = window.fake.folders.filter(({ id }) => id !== 'lab')
  })
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Move' }).click()
  await dialog.getByText('no longer in the list').waitFor()
  await expect.poll(() => place.inputValue()).toBe('site')

  await dialog.getByRole('button', { name: 'Move' }).click()
  await expect.poll(() => dialog.count()).toBe(0)
  expect(await calls(page, 'moveFolder')).toEqual([['moveFolder', 'rack-2', 'lab']])
})

test('deleting a folder says what goes with it, and only does so when the user confirms', async () => {
  const page = await openWithFolders()
  await pick(page, 'Site', 'Delete')
  const dialog = page.getByRole('dialog')
  await dialog
    .getByText('It holds 3 hosts and 2 folders. Deleting it deletes them as well.')
    .waitFor()
  await page.keyboard.press('Enter')
  await expect.poll(() => dialog.count()).toBe(0)
  expect(await listed(page)).toEqual(everything)

  await pick(page, 'Site', 'Delete')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => listed(page)).toEqual(['Lab', 'spare'])
  await expectRow(page, 'lab')

  await pick(page, 'Lab', 'Delete')
  await dialog.getByText('It holds no hosts.').waitFor()
})

test('a folder that got more hosts in the meantime is only deleted when the user agrees to that', async () => {
  const page = await openWithFolders()
  await pick(page, 'Lab', 'Delete')
  await page.evaluate(() => {
    const [host] = window.fake.hosts
    window.fake.hosts = [...window.fake.hosts, { ...host, id: 'new', name: 'new', folderId: 'lab' }]
  })
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await dialog.getByText('nothing was deleted').waitFor()
  await dialog.getByText('It holds 1 host.').waitFor()

  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => dialog.count()).toBe(0)
  expect(await calls(page, 'deleteFolder')).toEqual([
    ['deleteFolder', 'lab', 0, 0],
    ['deleteFolder', 'lab', 1, 0]
  ])
})

test('a host can still be saved when its folder has gone in the meantime', async () => {
  const page = await openWithFolders()
  await pick(page, 'Lab', 'Add host here')
  await page.getByRole('dialog').getByLabel('Address').fill('new.example.com')
  await page.evaluate(() => {
    window.fake.folders = window.fake.folders.filter(({ id }) => id !== 'lab')
  })
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').getByText('no longer in the list').waitFor()
  await expect.poll(() => page.getByLabel('Folder').inputValue()).toBe('')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => listed(page)).toContain('new.example.com')
  const [, last] = await calls(page, 'addHost')
  expect(last[1]).not.toHaveProperty('folderId')
})

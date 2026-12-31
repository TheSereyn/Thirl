import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import type { SavedHost } from '../../../shared/hosts'
import {
  calls,
  change,
  connected,
  expectFocus,
  openReady,
  tabs,
  TERMINAL
} from '../../../../test/session'

function openWithHosts(): Promise<Page> {
  return openReady((fake) => {
    const host = (id: string, address: string, name: string, more = {}): SavedHost => {
      return { id, name, kind: 'ssh', address, notes: '', ...more }
    }
    fake.folders = [
      { id: 'site', name: 'Zürich' },
      { id: 'rack', name: 'Rack 4', parentId: 'site' }
    ]
    fake.hosts = [
      host('a', 'admin@switch-1.example.com', 'Access', { notes: 'Uplink to\nthe core' }),
      host('b', 'switch-2.example.com', 'Core', { folderId: 'rack' }),
      host('c', 'router.example.com', '', { folderId: 'site' })
    ]
  })
}

function field(page: Page): ReturnType<Page['locator']> {
  return page.getByRole('searchbox', { name: 'Search saved hosts' })
}

/** The lines of each result. */
async function found(page: Page): Promise<string[]> {
  const rows = page.getByRole('list', { name: 'Found hosts' }).locator('[data-row]')
  return (await rows.allInnerTexts()).map((text) => text.replace(/\n+/g, ' | '))
}

const access = 'Access | SSH · admin@switch-1.example.com'
const core = 'Core | SSH · switch-2.example.com | In Zürich / Rack 4'
const router = 'router.example.com | SSH | In Zürich'

test.each([
  ['its name, before those with the word elsewhere', 'CORE', [core, access]],
  ['its address', 'switch', [access, core]],
  ['its folder, also one further out, without the accent', 'zurich', [core, router]],
  ['its notes', 'uplink', [access]],
  ['each word in another place', ' rack  switch-2 ', [core]]
])('a host is found by %s', async (_, text, expected) => {
  const page = await openWithHosts()
  await field(page).fill(text)
  await expect.poll(() => found(page)).toEqual(expected)
})

test('a host with only one of the words is not found', async () => {
  const page = await openWithHosts()
  await field(page).fill('core router')
  await page.getByText('No saved host has all of this').waitFor()
  expect(await found(page)).toEqual([])
})

test('Enter goes to an open session without pressing Enter there', async () => {
  const page = await openWithHosts()
  await field(page).fill('core')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  await change(page, connected)
  await expectFocus(page, TERMINAL)
  await page.keyboard.type('reboot')

  await field(page).fill('core')
  await page.keyboard.press('Enter')
  await expectFocus(page, TERMINAL)
  await page.keyboard.type('!')
  const typed = async (): Promise<string> =>
    (await calls(page, 'write')).map((call) => call[2]).join('')
  await expect.poll(typed).toBe('reboot!')
})

test('Enter opens the first result, and shows the whole list again', async () => {
  const page = await openWithHosts()
  await field(page).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('core')
  await page.getByText('2 hosts found').waitFor()
  await page.keyboard.press('Enter')

  await expect.poll(async () => (await calls(page, 'open')).length).toBe(1)
  expect((await calls(page, 'open'))[0][1]).toBe('switch-2.example.com')
  await change(page, connected)
  await expect.poll(() => tabs(page)).toEqual(['Core, connected'])
  expect(await field(page).inputValue()).toBe('')
  await page.getByRole('list', { name: 'Zürich' }).waitFor()
})

test('the arrows go to the results, and typing there goes on with the search', async () => {
  const page = await openWithHosts()
  await field(page).fill('switch')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  const focused = page.locator(':focus')
  await expect.poll(() => focused.getAttribute('data-row')).toBe('b')

  await page.keyboard.type('-1')
  await expect.poll(() => found(page)).toEqual([access])
  await expectFocus(page, 'Search saved hosts')
  expect(await field(page).inputValue()).toBe('switch-1')

  await page.keyboard.press('Escape')
  await page.getByRole('list', { name: 'Saved hosts' }).waitFor()
  expect(await field(page).inputValue()).toBe('')
})

test('a result can be deleted, and a new host is there although it was not searched for', async () => {
  const page = await openWithHosts()
  await field(page).fill('switch')
  await page.getByRole('button', { name: 'Actions for Access' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => found(page)).toEqual([core])

  await page.getByRole('button', { name: 'Add host' }).click()
  await page.getByRole('dialog').getByLabel('Address').fill('new.example.com')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('list', { name: 'Saved hosts' }).getByText('new.example.com').waitFor()
})

test('deleting the last result goes back to the search, and the last host ends it', async () => {
  const page = await openWithHosts()
  const deleteFound = async (name: string): Promise<void> => {
    await field(page).fill(name)
    await page.getByRole('button', { name: `Actions for ${name}` }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  }
  await deleteFound('router.example.com')
  await expectFocus(page, 'Search saved hosts')

  await page.evaluate(() => {
    window.fake.folders = []
    window.fake.hosts = window.fake.hosts.slice(0, 1)
  })
  await deleteFound('Access')
  await page.getByText('No saved hosts yet').waitFor()
  expect(await page.getByText('No saved host has all of this').count()).toBe(0)
})

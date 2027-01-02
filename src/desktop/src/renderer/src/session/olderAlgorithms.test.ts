import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import {
  calls,
  change,
  connect,
  connected,
  expectFocus,
  openConnected,
  openReady,
  TERMINAL
} from '../../../../test/session'
import type { SessionStatus } from '../../../shared/session'

function needing(...olderAlgorithms: string[]): SessionStatus {
  return { state: 'ended', reason: 'noSharedAlgorithm', signInMethods: [], olderAlgorithms }
}

const allow = { name: 'Allow and connect' }

/** What each session was opened with. */
async function opened(page: Page, count: number): Promise<unknown[][]> {
  await expect.poll(async () => (await calls(page, 'open')).length).toBe(count)
  return calls(page, 'open')
}

/** Opens the interface with a saved host, and a session with it. */
async function openCore(): Promise<Page> {
  const page = await openReady((fake) => {
    const core = { id: 'a', name: 'Core', address: 'admin@switch-1', notes: 'Rack 4' }
    fake.hosts = [{ ...core, kind: 'ssh', passwordId: 'p1' }]
  })
  await page.locator('[data-row="a"]').click()
  await opened(page, 1)
  return page
}

test('names the older algorithms that a host needs, and allows them for this session only', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, needing('diffie-hellman-group14-sha1', 'ssh-rsa'))

  await page.getByRole('alert').getByText('diffie-hellman-group14-sha1, ssh-rsa').waitFor()
  await page.getByText('Older algorithms are less safe').waitFor()
  await page.getByText('for this session only').waitFor()
  await page.getByRole('button', allow).click()

  expect((await opened(page, 2))[1]).toContain('older')
  expect(await calls(page, 'changeHost')).toEqual([])

  // Another session with the same address does not have it.
  await change(page, needing())
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  expect((await opened(page, 3))[2]).not.toContain('older')
})

test('a session that was allowed them keeps them when it is saved as a host', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, needing('ssh-rsa'))
  await page.getByRole('button', allow).click()
  await opened(page, 2)
  await change(page, connected)
  await expectFocus(page, TERMINAL)

  await page.getByRole('button', { name: 'Save host' }).click()
  const form = page.getByRole('dialog', { name: 'Save host' })
  expect(await form.getByLabel('Allow older algorithms').isChecked()).toBe(true)
  await form.getByRole('button', { name: 'Save' }).click()

  await expect.poll(async () => (await calls(page, 'addHost')).length).toBe(1)
  expect((await calls(page, 'addHost'))[0][1]).toMatchObject({ allowsOlderAlgorithms: true })
})

test('for a saved host, it turns on the setting of the host and connects again', async () => {
  const page = await openCore()
  await change(page, needing('aes128-cbc'))
  await page.getByText('turns on the setting for Core').waitFor()
  await page.getByRole('button', allow).click()

  expect((await opened(page, 2))[1]).toContain('older')
  expect(await calls(page, 'changeHost')).toEqual([
    [
      'changeHost',
      'a',
      {
        name: 'Core',
        kind: 'ssh',
        address: 'admin@switch-1',
        notes: 'Rack 4',
        passwordId: 'p1',
        allowsOlderAlgorithms: true
      }
    ]
  ])
})

test('keeps the username that the user typed for a saved host without one', async () => {
  const page = await openReady((fake) => {
    fake.hosts = [{ id: 'a', name: 'Core', kind: 'ssh', address: 'switch-1', notes: '' }]
    fake.refusal = 1007
  })
  await page.locator('[data-row="a"]').click()
  await page.getByRole('dialog', { name: 'Who signs in?' }).waitFor()
  await page.evaluate(() => (window.fake.refusal = undefined))
  await page.keyboard.type('admin')
  await page.keyboard.press('Enter')
  await opened(page, 2)
  await change(page, needing('aes128-cbc'))
  await page.getByRole('button', allow).click()

  const [, , last] = await opened(page, 3)
  expect(last).toContain('admin@switch-1')
  expect(last).toContain('older')
})

test('says so when the saved host cannot be changed, and does not connect', async () => {
  const page = await openCore()
  await change(page, needing('aes128-cbc'))
  await page.evaluate(() => (window.fake.hostRefusal = 1011))
  await page.getByRole('button', allow).click()

  await page.getByRole('region', { name: 'Allow older algorithms?' }).getByRole('alert').waitFor()
  expect(await calls(page, 'open')).toHaveLength(1)
})

test('offers nothing when older algorithms would not help, or when that is not known', async () => {
  const page = await openReady()
  await connect(page)
  await change(page, needing())
  await page.getByRole('alert').getByText('algorithms that Thirl does not have').waitFor()
  expect(await page.getByRole('button', allow).count()).toBe(0)

  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await opened(page, 2)
  await change(page, { state: 'ended', reason: 'noSharedAlgorithm', signInMethods: [] })
  await page.getByRole('alert').getByText('offers no algorithm that Thirl allows').waitFor()
  expect(await page.getByRole('button', allow).count()).toBe(0)
})

test('offers it below the output of a session that ended before', async () => {
  const page = await openConnected()
  await change(page, { state: 'ended', reason: 'closedByHost', signInMethods: [] })
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await opened(page, 2)
  await change(page, needing('ssh-rsa'))
  await page.getByRole('button', allow).click()

  expect((await opened(page, 3))[2]).toContain('older')
})

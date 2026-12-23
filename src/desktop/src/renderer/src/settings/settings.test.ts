import type { Page } from '@playwright/test'
import { expect, test } from 'vitest'
import { openInterface } from '../../../../test/interface'
import { calls, expectFocus, openReady } from '../../../../test/session'

function mode(page: Page): Promise<string | null> {
  return page.getByRole('button', { name: 'Screen reader mode' }).getAttribute('aria-pressed')
}

function toggle(page: Page): Promise<void> {
  return page.getByRole('button', { name: 'Screen reader mode' }).click()
}

test('starts with screen reader mode as it was left', async () => {
  const page = await openReady((fake) => {
    fake.stored.settings.screenReaderMode = true
  })

  await expect.poll(() => mode(page)).toBe('true')
  expect(await calls(page, 'change')).toEqual([])
  expect(await page.getByRole('alert').count()).toBe(0)
})

test('shows that screen reader mode is on', async () => {
  const page = await openReady()
  const button = page.getByRole('button', { name: 'Screen reader mode' })
  const look = (): Promise<string> => button.evaluate((one) => getComputedStyle(one).boxShadow)
  expect(await look()).toBe('none')

  await toggle(page)

  await expect.poll(look).not.toBe('none')
})

test('reads the settings once the engine runs', async () => {
  const page = await openInterface((fake) => {
    fake.status = { state: 'starting' }
    fake.stored.settings.screenReaderMode = true
  })
  await page.getByText('Starting the engine').waitFor()
  expect(await mode(page)).toBe('false')

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '1.0' }))

  await expect.poll(() => mode(page)).toBe('true')
})

test('saves screen reader mode each time it changes', async () => {
  const page = await openReady()

  await toggle(page)
  await expect.poll(() => mode(page)).toBe('true')
  await toggle(page)
  await expect.poll(() => mode(page)).toBe('false')

  await expect
    .poll(() => calls(page, 'change'))
    .toEqual([
      ['change', { screenReaderMode: true }],
      ['change', { screenReaderMode: false }]
    ])
})

test('keeps what the user chose while the settings were read', async () => {
  const page = await openReady((fake) => {
    fake.beforeRead = new Promise((resolve) => Object.assign(window, { finishRead: resolve }))
  })
  await toggle(page)
  await expect.poll(() => mode(page)).toBe('true')

  await page.evaluate(async () => {
    Reflect.get(window, 'finishRead')()
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  expect(await mode(page)).toBe('true')
})

test('saves what the user chose while the engine started, and still says that the file was damaged', async () => {
  const page = await openInterface((fake) => {
    fake.status = { state: 'starting' }
    fake.stored.isUnreadable = true
  })
  await page.getByText('Starting the engine').waitFor()
  await toggle(page)
  await expect.poll(() => mode(page)).toBe('true')
  expect(await calls(page, 'change')).toEqual([])

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '1.0' }))

  await expect.poll(() => calls(page, 'change')).toEqual([['change', { screenReaderMode: true }]])
  await page.getByRole('alert').getByText('could not read its settings').waitFor()
  expect(await mode(page)).toBe('true')
})

test('says when the settings could not be read, until the user dismisses it', async () => {
  const page = await openReady((fake) => {
    fake.stored.isUnreadable = true
  })
  const notice = page.getByRole('alert')
  await notice.getByText('could not read its settings').waitFor()
  expect(await mode(page)).toBe('false')
  await expectFocus(page, 'Address')

  await notice.getByRole('button', { name: 'Dismiss' }).click()

  await expect.poll(() => notice.count()).toBe(0)
  await expectFocus(page, 'Address')
})

test('says when a setting could not be saved, and still uses it', async () => {
  const page = await openReady((fake) => {
    fake.canSave = false
  })

  await toggle(page)

  await page.getByRole('alert').getByText('could not save').waitFor()
  expect(await mode(page)).toBe('true')

  await page.evaluate(() => (window.fake.canSave = true))
  await toggle(page)
  await expect.poll(() => page.getByRole('alert').count()).toBe(0)
})

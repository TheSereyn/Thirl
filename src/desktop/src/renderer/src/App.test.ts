import { expect, test } from 'vitest'
import { openInterface } from '../../../test/interface'
import type { EngineFailure } from '../../shared/engineStatus'

test('shows that the engine is starting, then that it is ready', async () => {
  const page = await openInterface((fake) => {
    fake.status = { state: 'starting' }
  })
  await page.getByRole('status').getByText('Starting the engine').waitFor()

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '4.5.6' }))

  await page.getByRole('status').getByText('Ready to connect').waitFor()
  expect(await page.getByRole('button', { name: 'Connect' }).isEnabled()).toBe(true)
})

test.each<[EngineFailure, string]>([
  ['missing', 'Part of Thirl is missing'],
  ['no-answer', 'did not answer'],
  ['version-mismatch', 'parts do not match'],
  ['stopped', 'engine stopped'],
  ['keeps-stopping', 'engine keeps stopping']
])('announces the failure %s in plain words', async (reason, words) => {
  const page = await openInterface()
  await page.getByRole('status').getByText('Ready').waitFor()

  await page.evaluate((reason) => window.fake.changeStatus({ state: 'failed', reason }), reason)

  await page.getByRole('alert').getByText(words).waitFor()
  expect(await page.getByText('Ready to connect').count()).toBe(0)
  expect(await page.getByRole('button', { name: 'Connect' }).isEnabled()).toBe(false)
})

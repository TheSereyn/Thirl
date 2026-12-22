import { expect, test } from 'vitest'
import { openInterface } from '../../../test/interface'
import type { EngineFailure } from '../../shared/engineStatus'

test('shows that the engine is starting, then that it is ready', async () => {
  const page = await openInterface((fake) => {
    fake.status = { state: 'starting' }
  })
  await page.getByRole('status').getByText('Starting the engine').waitFor()

  await page.evaluate(() => window.fake.changeStatus({ state: 'running', version: '4.5.6' }))

  await page.getByRole('status').getByText('4.5.6').waitFor()
})

test.each<[EngineFailure, string]>([
  ['missing', 'Part of Thirl is missing'],
  ['no-answer', 'did not answer'],
  ['version-mismatch', 'parts do not match'],
  ['stopped', 'engine stopped']
])('announces the failure %s in plain words', async (reason, words) => {
  const page = await openInterface()
  await page.getByRole('status').waitFor()

  await page.evaluate((reason) => window.fake.changeStatus({ state: 'failed', reason }), reason)

  await page.getByRole('alert').getByText(words).waitFor()
  expect(await page.getByRole('status').count()).toBe(0)
})

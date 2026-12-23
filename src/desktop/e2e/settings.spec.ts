import { expect, test } from '@playwright/test'
import { existsSync, writeFileSync } from 'node:fs'
import { launchThirl } from './thirl'

test('keeps screen reader mode after a restart, and starts with a damaged file', async () => {
  const file = test.info().outputPath('user-data/settings.json')
  const mode = { name: 'Screen reader mode' }

  const first = await launchThirl()
  const button = (await first.firstWindow()).getByRole('button', mode)
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => existsSync(file)).toBe(true)
  await first.close()

  const second = await launchThirl()
  const page = await second.firstWindow()
  await expect(page.getByRole('button', mode)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await second.close()

  writeFileSync(file, '{ damaged')
  const third = await launchThirl()
  const damaged = await third.firstWindow()
  await expect(damaged.getByRole('alert')).toContainText('could not read its settings')
  await expect(damaged.getByText('Ready to connect')).toBeVisible()
  await expect(damaged.getByRole('button', mode)).toHaveAttribute('aria-pressed', 'false')
  await third.close()
})

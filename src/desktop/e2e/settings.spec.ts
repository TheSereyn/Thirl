import { expect, test } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { launchThirl } from './thirl'

test('keeps the settings after a restart, and starts with a damaged file', async () => {
  const file = test.info().outputPath('user-data/settings.json')
  const mode = { name: 'Screen reader mode' }

  const first = await launchThirl()
  const firstPage = await first.firstWindow()
  const button = firstPage.getByRole('button', mode)
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => existsSync(file)).toBe(true)
  await firstPage.getByRole('button', { name: 'Settings' }).click()
  await firstPage.getByRole('radio', { name: 'Dracula' }).check()
  await firstPage.getByLabel('Font size').fill('20')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('"terminalFontSize": 20')
  await firstPage.getByLabel('Line spacing').fill('1.5')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('"terminalLineHeight": 1.5')
  await first.close()

  const second = await launchThirl()
  const page = await second.firstWindow()
  await expect(page.getByRole('button', mode)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('radio', { name: 'Dracula' })).toBeChecked()
  await expect(page.getByLabel('Font size')).toHaveValue('20')
  await expect(page.getByLabel('Line spacing')).toHaveValue('1.5')
  await second.close()

  writeFileSync(file, '{ damaged')
  const third = await launchThirl()
  const damaged = await third.firstWindow()
  await expect(damaged.getByRole('alert')).toContainText('could not read its settings')
  await expect(damaged.getByText('Ready to connect')).toBeVisible()
  await expect(damaged.getByRole('button', mode)).toHaveAttribute('aria-pressed', 'false')
  await third.close()
})

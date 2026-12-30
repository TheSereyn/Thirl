import { expect, test, type Page } from '@playwright/test'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { startTelnetServer } from './telnetServer'
import { launchThirl, readablePage } from './thirl'

function listed(page: Page, name: string): ReturnType<Page['locator']> {
  return page.getByRole('navigation', { name: 'Hosts' }).getByRole('button', { name })
}

test('saves a host, opens it with a click, and still has it after a restart', async () => {
  const file = test.info().outputPath('user-data/hosts.json')
  const server = await startTelnetServer()
  try {
    const first = await launchThirl()
    const page = await readablePage(first)
    await page.getByRole('button', { name: 'Add host' }).click()
    const form = page.getByRole('dialog', { name: 'Add host' })
    await form.getByLabel('Kind of session').selectOption('Telnet')
    await form.getByLabel('Address').fill(server.address)
    await form.getByLabel('Name').fill('Access switch')
    await form.getByRole('button', { name: 'Save' }).click()
    await listed(page, 'Access switch').click()
    await expect(page.locator('.xterm-rows')).toContainText('Switch>')
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    // Not close(), because Thirl would ask about the session.
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await first.close()

    const second = await launchThirl()
    const again = await readablePage(second)
    await listed(again, 'Access switch').click()
    await expect(again.locator('.xterm-rows')).toContainText('Switch>')
    await second.close()
  } finally {
    await server.stop()
  }

  writeFileSync(file, '{ damaged')
  const third = await launchThirl()
  const page = await third.firstWindow()
  await expect(page.getByRole('alert')).toContainText('could not read your saved hosts')
  expect(readFileSync(file, 'utf8')).toBe('{ damaged')
  await third.close()
})

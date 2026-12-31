import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { startTelnetServer } from './telnetServer'
import { launchThirl, readablePage } from './thirl'

function listed(page: Page, name: string): ReturnType<Page['locator']> {
  return page.getByRole('list', { name: 'Saved hosts' }).getByRole('button', { name }).first()
}

test('saves a host, opens it with a click, still has it after a restart, and changes and deletes it', async () => {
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
    // Another name shows at once, without a question.
    await again.getByRole('button', { name: 'Actions for Access switch' }).click()
    await again.getByRole('menuitem', { name: 'Edit' }).click()
    await again.getByLabel('Name').fill('Rack switch')
    await again.getByRole('button', { name: 'Save' }).click()
    await expect(listed(again, 'Rack switch')).toBeVisible()
    await expect(again.getByRole('tab', { name: 'Rack switch, connected' })).toBeVisible()
    await expect(again.getByRole('dialog')).toHaveCount(0)
    // A second click goes to the open session, and the menu opens one more.
    await listed(again, 'Rack switch').click()
    await expect(again.getByRole('tab')).toHaveCount(1)
    await again.getByRole('button', { name: 'Actions for Rack switch' }).click()
    await again.getByRole('menuitem', { name: 'Open another session' }).click()
    await expect(again.getByRole('tab')).toHaveCount(2)
    const open = again.getByRole('list', { name: 'Open sessions' }).getByRole('button')
    await expect(open).toHaveText(Array(2).fill(/connected/))
    await open.first().click()
    await expect(again.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true')
    for (let left = 2; left > 0; left--) {
      await again.keyboard.press('Control+Shift+W')
      await again.getByRole('button', { name: 'End the session and close' }).click()
    }
    await again.getByRole('button', { name: 'Actions for Rack switch' }).click()
    await again.getByRole('menuitem', { name: 'Delete' }).click()
    await again.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(again.getByText('No saved hosts yet')).toBeVisible()
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ hosts: [], folders: [] })
    await second.close()
  } finally {
    await server.stop()
  }

  writeFileSync(file, '{ damaged')
  const third = await launchThirl()
  const page = await third.firstWindow()
  await expect(page.getByRole('alert')).toContainText('saved hosts are damaged')
  expect(readFileSync(file, 'utf8')).toBe('{ damaged')
  await third.close()
})

test('saves no password in an address, and takes one out that an earlier version saved', async () => {
  const file = test.info().outputPath('user-data/hosts.json')
  const old = { id: 'a', kind: 'ssh', name: 'Core', address: 'admin:hunter2@switch-1', notes: '' }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ hosts: [old], folders: [] }))
  const app = await launchThirl()
  const page = await app.firstWindow()
  await expect(page.getByRole('alert')).toContainText('in the username of Core')
  await expect(listed(page, 'Core')).toContainText('admin@switch-1')
  expect(readFileSync(file, 'utf8')).not.toContain('hunter2')

  await page.getByRole('button', { name: 'Add host' }).click()
  const form = page.getByRole('dialog', { name: 'Add host' })
  await form.getByLabel('Address').fill('admin:hunter2@switch-2')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByRole('alert')).toContainText('a password can follow the colon')
  expect(readFileSync(file, 'utf8')).not.toContain('switch-2')
  await app.close()
})

test('keeps hosts in folders over a restart, moves one, and deletes a folder with what it holds', async () => {
  const first = await launchThirl()
  const page = await first.firstWindow()
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByLabel('Name').fill('Site')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Actions for Site' }).click()
  await page.getByRole('menuitem', { name: 'New folder here' }).click()
  await page.getByLabel('Name').fill('Rack 4')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Actions for Rack 4' }).click()
  await page.getByRole('menuitem', { name: 'Add host here' }).click()
  await page.getByRole('dialog').getByLabel('Address').fill('switch-1.example.com')
  await page.getByRole('button', { name: 'Save' }).click()
  const inRack = page.getByRole('list', { name: 'Rack 4' })
  await expect(inRack.getByRole('button', { name: 'switch-1' }).first()).toBeVisible()
  // The engine knows the names, and the page says so.
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByLabel('Name').fill('SITE')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toContainText('already a folder with this name')
  await first.close()

  const second = await launchThirl()
  const again = await second.firstWindow()
  await again.getByRole('searchbox', { name: 'Search saved hosts' }).fill('rack switch')
  await expect(again.getByRole('list', { name: 'Found hosts' })).toContainText('In Site / Rack 4')
  await again.keyboard.press('Escape')
  await again.getByRole('button', { name: 'Actions for switch-1' }).click()
  await again.getByRole('menuitem', { name: 'Edit' }).click()
  await again.getByLabel('Folder').selectOption('Site')
  await again.getByRole('button', { name: 'Save' }).click()
  await expect(again.getByRole('button', { name: /^Rack 4/ })).toContainText('no hosts')
  const move = async (folder: string, place: string): Promise<void> => {
    await again.getByRole('button', { name: `Actions for ${folder}` }).click()
    await again.getByRole('menuitem', { name: 'Move' }).click()
    await again.getByLabel('Move to').selectOption(place)
    await again.getByRole('dialog').getByRole('button', { name: 'Move' }).click()
  }
  await move('Site', 'Site / Rack 4')
  await expect(again.getByRole('dialog')).toContainText('cannot move into itself')
  await again.keyboard.press('Escape')
  await move('Rack 4', 'Top level')
  await expect(again.getByRole('list', { name: 'Site' })).not.toContainText('Rack 4')
  await move('Rack 4', 'Site')
  await expect(again.getByRole('list', { name: 'Site' })).toContainText('Rack 4')
  await again.getByRole('button', { name: 'Actions for Site' }).click()
  await again.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(again.getByRole('dialog')).toContainText('It holds 1 host and 1 folder')
  await again.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(again.getByText('No saved hosts yet')).toBeVisible()
  await second.close()
})

test('saves a running session as a host, which the list then goes to', async () => {
  const server = await startTelnetServer()
  try {
    const app = await launchThirl()
    const page = await readablePage(app)
    await page.getByLabel('Kind of session').selectOption('Telnet')
    await page.getByLabel('Address').fill(server.address)
    await page.keyboard.press('Enter')
    await expect(page.locator('.xterm-rows')).toContainText('Switch>')
    await page.getByRole('button', { name: 'Save host' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('Access switch')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tab', { name: 'Access switch, connected' })).toBeVisible()
    await listed(page, 'Access switch').click()
    await expect(page.getByRole('tab')).toHaveCount(1)
    await page.keyboard.press('Control+Shift+W')
    await page.getByRole('button', { name: 'End the session and close' }).click()
    await app.close()

    const again = await launchThirl()
    await expect(listed(await again.firstWindow(), 'Access switch')).toContainText(server.address)
    await again.close()
  } finally {
    await server.stop()
  }
})

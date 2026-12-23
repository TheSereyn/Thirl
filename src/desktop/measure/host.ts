import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startOpenSshServer, type OpenSshServer } from '../e2e/opensshServer'
import { launchThirl, signIn } from '../e2e/thirl'
import { installProbe } from './probe'

export interface Connected {
  app: ElectronApplication
  page: Page
  server: OpenSshServer
  /** The account on the host writes here, such as the times that it saw. */
  folder: string
}

/** Runs a measurement in Thirl with one session, and clears everything away afterwards. */
export async function withSession(
  serverOptions: string[],
  measure: (connected: Connected) => Promise<void>
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'thirl-measure-'))
  chmodSync(folder, 0o777)
  const options = ['SetEnv LANG=C.UTF-8', ...serverOptions]
  const server = await startOpenSshServer(...options.flatMap((option) => ['--option', option]))
  const app = await launchThirl()
  try {
    const page = await app.firstWindow()
    await page.addInitScript(installProbe)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Connect' })).toBeEnabled()
    await page.keyboard.type(server.address)
    await signIn(page, server.password)
    await expect(page.getByRole('button', { name: 'End session' })).toBeVisible()
    await measure({ app, page, server, folder })
  } finally {
    await app.close()
    await server.stop()
    rmSync(folder, { recursive: true })
  }
}

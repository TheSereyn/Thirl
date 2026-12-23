import { defineConfig } from '@playwright/test'

/** The whole-app tests. They need a build of both halves, and a display. */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  // The first start on a fresh machine is slow. Longer than this is a fault.
  expect: { timeout: 15_000 },
  timeout: 60_000,
  use: { screenshot: 'only-on-failure' }
})

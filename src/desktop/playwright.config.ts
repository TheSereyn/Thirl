import { defineConfig } from '@playwright/test'

/** The whole-app tests. They need a build of both halves, and a display. */
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  reporter: 'list'
})

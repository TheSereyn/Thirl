import { defineConfig } from '@playwright/test'

/** The measurements. `npm run measure` makes the production builds first. */
export default defineConfig({
  testDir: 'measure',
  // One at a time, because they share the processor that they measure.
  workers: 1,
  timeout: 10 * 60_000,
  reporter: 'list'
})

import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  // Each test starts Electron and pi; running them side by side only makes timeouts likelier.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  outputDir: 'test-results/playwright',
  // No annotation reporter: GitHub keeps ten errors per step, and ci-run.mjs needs one for the end of the log.
  reporter: 'list',
})

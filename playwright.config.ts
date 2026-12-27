import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  // Each test starts Electron and pi; running them side by side only makes timeouts likelier.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  outputDir: 'test-results/playwright',
  reporter: process.env.GITHUB_ACTIONS ? [['list'], ['github']] : [['list']],
})

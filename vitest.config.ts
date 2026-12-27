import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts', 'test/integration/**/*.test.ts'],
    // Integration tests start a real pi process; a cold start on Windows takes a while.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Set, so that Vitest does not add its annotation reporter on CI; see playwright.config.ts.
    reporters: ['default'],
  },
})

import { defineConfig } from '@playwright/test'

// Runs the parity file on Playwright itself: what it expects has to be true there first.
export default defineConfig({
  testDir: 'api',
  testMatch: /parity\.spec\.ts/,
  outputDir: '../test-results/playwright',
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }, { name: 'webkit', use: { browserName: 'webkit' } }, { name: 'firefox', use: { browserName: 'firefox' } }],
})

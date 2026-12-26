import { defineConfig } from '@playwright/test'

// Both tools read this file. The timeouts are the ones a new project starts with.
export default defineConfig({ testDir: '.', fullyParallel: true, workers: 4, projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] })

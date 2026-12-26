import { defineConfig, devices } from 'bonker-browser'

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The Chrome people use, headless. It opens tabs, windows and icons in ways the headless shell doesn't.
    { name: 'whole-chrome', use: { ...devices['Desktop Chrome'], channel: 'chromium' }, testMatch: /(basics|idle|motion|renewed|context\.parity|api\/parity)\.spec\.ts/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
})

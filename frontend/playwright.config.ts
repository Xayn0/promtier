import { defineConfig, devices } from '@playwright/test'

// Playwright drives a real browser (Chromium) through the app, for checks that need real
// layout: screenshots at several widths, horizontal overflow, tap-target sizes. Run it with
// `npm run e2e`. The API is faked inside each test (see e2e/responsive.spec.ts), so only the
// Vite dev server is needed; Playwright starts it on its own port and stops it afterwards.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'npx vite --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})

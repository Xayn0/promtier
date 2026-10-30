import { defineConfig, devices } from '@playwright/test'

// Playwright drives a real browser (Chromium) through the app, for checks that need a real page.
// Run it with `npm run e2e`. The API is faked inside each test, so no backend is needed.
// Two projects (groups of tests), each against its own server, both started and stopped by
// Playwright:
// - responsive: the Vite dev server; screenshots at several widths, overflow, tap targets.
// - csp: the production build served with vercel.json's security headers (e2e/csp-server.mjs),
//   to prove the Content-Security-Policy doesn't break the app.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  fullyParallel: true,
  reporter: [['list']],
  use: devices['Desktop Chrome'],
  projects: [
    { name: 'responsive', testMatch: 'responsive.spec.ts', use: { baseURL: 'http://localhost:4173' } },
    { name: 'csp', testMatch: 'csp.spec.ts', use: { baseURL: 'http://localhost:4174' } },
  ],
  webServer: [
    {
      command: 'npx vite --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run build && node e2e/csp-server.mjs',
      url: 'http://localhost:4174',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})

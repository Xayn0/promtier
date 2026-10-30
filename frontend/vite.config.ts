import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// vitest/config's defineConfig is Vite's, plus the `test` block below (Vitest reads this same
// file, so tests see the same plugins as the app).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // In dev, forward /api calls to the local FastAPI server.
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
  test: {
    // jsdom is a fake browser (document, window, history) that runs inside Node.
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Only the unit tests in src/; the Playwright browser tests in e2e/ run separately (npm run e2e).
    include: ['src/**/*.test.{ts,tsx}'],
    // The whole-app tests (axe, end-to-end flows) render everything; give them room on slow machines.
    testTimeout: 20_000,
    // Tests normally get empty CSS. The contrast test reads index.css's colour tokens, so it's let through.
    css: { include: [/index\.css/] },
  },
})

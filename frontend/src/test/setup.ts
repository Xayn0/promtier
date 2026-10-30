// Runs before every test file (vite.config.ts > test.setupFiles).
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
// Adds DOM matchers to expect(), e.g. expect(el).toBeInTheDocument().
import '@testing-library/jest-dom/vitest'

// Unmount whatever a test rendered and forget anything saved, so the next test starts clean.
afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

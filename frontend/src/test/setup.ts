// Runs before every test file (vite.config.ts > test.setupFiles).
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
// Adds DOM matchers to expect(), e.g. expect(el).toBeInTheDocument().
import '@testing-library/jest-dom/vitest'

// Unmount whatever a test rendered, so the next test starts with an empty page.
afterEach(() => {
  cleanup()
})

import { expect, test } from '@playwright/test'

// The plan's Phase 8: check that the Content-Security-Policy in vercel.json doesn't break the app.
// The page is the production build served with the same headers (e2e/csp-server.mjs). A CSP
// tells the browser which sources of scripts, styles, fonts and connections are allowed; anything
// else is blocked and reported as a "securitypolicyviolation" event, which this test collects.

test('the production build runs under the deployed security headers', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { cspViolations: string[] }).cspViolations = seen
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  // The API is faked (only the page and its files come from the server).
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.fulfill({ json: { prompt: '## Task\nA haiku about autumn' } }),
  )

  const response = await page.goto('/?mode=text')
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")

  await page.getByLabel('Describe what you want the AI to do').fill('A haiku about autumn')
  await page.getByRole('button', { name: 'Generate prompt' }).click()
  await expect(page.getByRole('region', { name: 'Generated prompt' })).toContainText('A haiku about autumn')

  // Styles applied: the page background is the bg token, not the browser's default white.
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(background).toBe('rgb(30, 28, 25)')

  const violations = await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)
  expect(violations).toEqual([])
})

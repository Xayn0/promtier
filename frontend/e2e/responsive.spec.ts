import { expect, test, type Page } from '@playwright/test'

// The plan's Phase 7 responsive check, in a real browser: every mode plus the result state, at
// five widths from a small phone to a desktop. For each one it saves a full-page screenshot to
// e2e/screenshots/ (gitignored), checks that nothing scrolls sideways, and on phone widths
// checks that every tap target is at least 44px high.

const WIDTHS = [360, 390, 768, 1024, 1280]
const PHONE_MAX = 480
const TAP_MIN = 44

const QUESTION = {
  id: 'output',
  type: 'single',
  text: 'What should the AI produce?',
  options: [
    { id: 'email', label: 'Email' },
    { id: 'code', label: 'Code' },
    { id: 'essay', label: 'Essay/article' },
  ],
  allowOther: true,
}

const PROMPT = [
  '[mock] A prompt for the screenshot.',
  '',
  '## Task',
  'Write a polite but firm email to my landlord asking them to fix the heating before winter.',
  '',
  '## Constraints',
  "- Stay within what the user asked for; don't add requirements.",
].join('\n')

// A fake backend: page.route intercepts the browser's requests to /api and answers them here.
// (A function, not the glob '**/api/**', which would also catch the app's own src/api/client.ts.)
async function fakeApi(page: Page) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const path = new URL(route.request().url()).pathname
      const body =
        path === '/api/health'
          ? { status: 'ok', version: '2.0.0', apiBaseUrl: 'https://api.promtier.example' }
          : path === '/api/next-question'
            ? { done: false, question: QUESTION }
            : path === '/api/translate'
              ? { english: 'Help me plan a surprise party for my sister.' }
              : { prompt: PROMPT }
      await route.fulfill({ json: body })
    },
  )
}

// Each state: how to get there from a fresh page.
const STATES: Record<string, (page: Page) => Promise<void>> = {
  'free-text': async (page) => {
    await page.goto('/?mode=text')
  },
  mcq: async (page) => {
    await page.goto('/?mode=mcq')
    await page.getByLabel('What do you want the AI to help with?').fill('A cover letter')
    await page.getByRole('button', { name: 'Start' }).click()
    await page.getByRole('heading', { name: QUESTION.text }).waitFor()
  },
  'your-language': async (page) => {
    await page.goto('/?mode=native')
    await page.getByLabel('Describe what you want, in German').fill('Hilf mir, eine Party zu planen.')
    await page.getByRole('button', { name: 'Translate to English' }).click()
    await page.getByLabel("English version, edit if anything's off").waitFor()
  },
  hybrid: async (page) => {
    await page.goto('/?mode=hybrid')
    await page.getByLabel("Describe what you need; we'll ask about anything missing").fill('Help me with something')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('heading', { name: QUESTION.text }).waitFor()
  },
  result: async (page) => {
    await page.goto('/?mode=text')
    await page.getByLabel('Describe what you want the AI to do').fill('An email to my landlord')
    await page.getByRole('button', { name: 'Generate prompt' }).click()
    await page.getByRole('region', { name: 'Generated prompt' }).waitFor()
  },
  developers: async (page) => {
    await page.goto('/developers')
    await page.getByRole('heading', { name: 'Developer Console' }).waitFor()
  },
}

for (const width of WIDTHS) {
  for (const [name, reach] of Object.entries(STATES)) {
    test(`${name} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await fakeApi(page)
      await reach(page)
      await page.screenshot({ path: `e2e/screenshots/${name}-${width}.png`, fullPage: true })

      // No sideways scrolling: the page is never wider than the window.
      const overflow = await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)
      expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0)

      if (width <= PHONE_MAX) {
        // Every visible button, link, tab and text field is at least 44px high (easy to tap).
        const small = await page.evaluate((min) => {
          const targets = document.querySelectorAll<HTMLElement>(
            'button, a[href], [role="tab"], input:not([type="radio"]), textarea, label:has(input[type="radio"])',
          )
          return [...targets]
            .filter((el) => el.offsetParent !== null && !el.closest('.sr-only'))
            .map((el) => ({ el, h: el.getBoundingClientRect().height }))
            .filter(({ h }) => h > 0 && h < min)
            .map(
              ({ el, h }) =>
                `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(h)}px`,
            )
        }, TAP_MIN)
        expect(small, 'tap targets under 44px').toEqual([])
      }
    })
  }
}

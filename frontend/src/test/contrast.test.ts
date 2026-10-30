import { describe, expect, it } from 'vitest'
// `?raw` is a Vite feature: import the file's text as a string instead of applying it as CSS.
// (vite.config.ts > test.css lets this one stylesheet through in tests.)
import css from '../index.css?raw'

// The plan's Phase 7 contrast check. It reads the colour tokens straight from index.css, so if
// someone edits a token and breaks readability, this test fails and says which pair.
//
// WCAG AA asks for a contrast ratio of at least 4.5:1 for normal text, and 3:1 for large text
// and for the parts of controls you need to see (input borders, focus rings). The ratio compares
// the relative luminance (perceived brightness) of the two colours: 1:1 is identical, 21:1 is
// black on white.

const TOKENS = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]))

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const TEXT = 4.5
const UI = 3

// [foreground token, background token, minimum, where it's used]
const PAIRS: [string, string, number, string][] = [
  ['fg', 'bg', TEXT, 'body text'],
  ['fg', 'surface', TEXT, 'text on cards'],
  ['fg', 'surface-raised', TEXT, 'hovered buttons, toasts'],
  ['fg', 'selected', TEXT, 'a picked option'],
  ['fg', 'ink', TEXT, 'the Copy button'],
  ['fg-muted', 'bg', TEXT, 'secondary text'],
  ['fg-muted', 'surface', TEXT, 'secondary text on cards'],
  ['fg-muted', 'surface-sunken', TEXT, 'secondary text in sunken boxes'],
  ['fg-muted', 'surface-raised', TEXT, 'secondary text, hovered'],
  ['fg-muted', 'header', TEXT, 'nav links'],
  ['fg-subtle', 'bg', TEXT, 'hints'],
  ['fg-subtle', 'surface', TEXT, 'hints on cards'],
  ['fg-subtle', 'surface-sunken', TEXT, 'placeholders in text boxes'],
  ['fg-subtle', 'surface-raised', TEXT, 'hints in hovered items'],
  ['ink', 'paper', TEXT, 'the prompt'],
  ['ink-muted', 'paper', TEXT, 'counts and notes on the paper panel'],
  ['on-accent', 'accent', TEXT, 'primary buttons'],
  ['on-accent', 'accent-hover', TEXT, 'primary buttons, hovered'],
  ['accent', 'selected', TEXT, 'accent badges'],
  ['accent', 'surface', TEXT, '"Question N" label'],
  ['danger', 'surface', TEXT, 'error messages'],
  ['danger', 'surface-sunken', TEXT, 'error messages in sunken boxes'],
  ['accent', 'bg', UI, 'focus ring'],
  ['accent', 'surface', UI, 'focus ring on cards, selected option border'],
  ['accent', 'surface-sunken', UI, 'focus ring / focused input border'],
  ['ink', 'paper', UI, 'focus ring on the paper panel'],
  ['line-input', 'surface', UI, 'text field border, outside'],
  ['line-input', 'surface-sunken', UI, 'text field border, inside'],
]

describe('colour contrast (WCAG AA)', () => {
  it('finds the tokens in index.css', () => {
    expect(Object.keys(TOKENS).length).toBeGreaterThan(15)
  })

  it.each(PAIRS)('%s on %s is at least %s:1 (%s)', (fg, bg, min) => {
    expect(TOKENS[fg], `token --color-${fg}`).toBeDefined()
    expect(TOKENS[bg], `token --color-${bg}`).toBeDefined()
    expect(contrast(TOKENS[fg], TOKENS[bg])).toBeGreaterThanOrEqual(min)
  })
})

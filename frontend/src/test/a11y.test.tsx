import { act, fireEvent, render, screen } from '@testing-library/react'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'
import { MODES, type Mode } from '../types.ts'

// Automated accessibility checks (the plan's Phase 7). axe-core is the engine behind most
// accessibility checkers: it scans the rendered page for problems such as inputs without labels,
// buttons without names, broken ARIA, duplicate ids or skipped heading levels.
//
// Colour contrast is switched off here because jsdom doesn't draw anything, so axe can't measure
// it; src/test/contrast.test.ts checks every colour pair from the design tokens instead.

async function violations() {
  const results = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })
  // A readable summary on failure: rule id, what's wrong, and the offending elements.
  return results.violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

function renderApp(mode: Mode) {
  window.history.replaceState(null, '', `/?mode=${mode}`)
  return render(
    <ToastProvider>
      <App />
    </ToastProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ prompt: '## Task\nWrite a haiku' }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ),
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // Reduced motion on, so finished prompts show at once (the reveal has its own tests).
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('accessibility (axe)', () => {
  it.each(MODES)('the %s mode has no violations', async (mode) => {
    renderApp(mode)
    expect(await violations()).toEqual([])
  })

  it('the result state (a generated prompt) has no violations', async () => {
    renderApp('text')
    fireEvent.change(screen.getByLabelText('Describe what you want the AI to do'), { target: { value: 'A haiku' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Generate prompt' })))
    expect(screen.getByRole('region', { name: 'Generated prompt' })).toBeInTheDocument()
    expect(await violations()).toEqual([])
  })
})

describe('keyboard', () => {
  // The WAI-ARIA tabs pattern: only the selected tab is in the Tab order (roving tabindex), the
  // arrow keys move between tabs, Home/End jump to the first/last, and each tab points at the
  // panel it controls.
  it('the mode tabs follow the tabs pattern', () => {
    renderApp('text')
    const tabs = screen.getAllByRole('tab')
    const selected = screen.getByRole('tab', { selected: true })
    expect(selected).toHaveTextContent('Free text')
    expect(tabs.filter((t) => t.tabIndex === 0)).toEqual([selected])
    for (const tab of tabs) expect(tab).toHaveAttribute('aria-controls', 'mode-panel')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', selected.id)

    fireEvent.keyDown(selected, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Your language')
    expect(screen.getByRole('tab', { selected: true })).toHaveFocus()

    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'End' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Hybrid')
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Multiple choice') // wraps
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowLeft' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Hybrid')
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'Home' })
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Multiple choice')
  })

  it('a skip link jumps to the main content', () => {
    renderApp('text')
    const skip = screen.getByRole('link', { name: 'Skip to main content' })
    expect(skip).toHaveAttribute('href', '#main')
    expect(document.getElementById('main')).toHaveAttribute('tabindex', '-1')
  })
})

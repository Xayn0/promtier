import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ResultView from './ResultView.tsx'
import ToastProvider from './toast/ToastProvider.tsx'

// jsdom has no ResizeObserver (ResultView uses it to place the scroll fades); a do-nothing
// stand-in is enough here.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

function renderResult(props: Partial<Parameters<typeof ResultView>[0]> = {}) {
  return render(
    <ToastProvider>
      <ResultView prompt="One two three" loading={false} onStartOver={() => {}} {...props} />
    </ToastProvider>,
  )
}

describe('ResultView', () => {
  it('shows the word and character counts', () => {
    renderResult()
    expect(screen.getByText('3 words · 13 characters')).toBeInTheDocument()
  })

  it('Regenerate calls its handler, and is hidden without one', () => {
    const onRegenerate = vi.fn()
    const { unmount } = renderResult({ onRegenerate })
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    expect(onRegenerate).toHaveBeenCalledOnce()
    unmount()

    renderResult()
    expect(screen.queryByRole('button', { name: 'Regenerate' })).not.toBeInTheDocument()
  })

  it('shows the skeleton instead of the prompt while loading', () => {
    renderResult({ loading: true })
    expect(screen.getByText('Generating your prompt')).toBeInTheDocument()
    expect(screen.queryByText('One two three')).not.toBeInTheDocument()
  })
})

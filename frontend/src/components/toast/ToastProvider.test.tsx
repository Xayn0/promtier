import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ToastProvider, { MAX_TOASTS, TOAST_DURATION_MS } from './ToastProvider.tsx'
import { useToast } from './useToast.ts'

// A test-only component that shows a toast when its button is clicked.
function Trigger({ message }: { message: string }) {
  const toast = useToast()
  return <button onClick={() => toast.success(message)}>show {message}</button>
}

// Fake timers replace setTimeout with a clock the test controls: vi.advanceTimersByTime(3000)
// "waits" 3 seconds instantly, so the auto-dismiss can be tested without slowing the suite.
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('ToastProvider', () => {
  it('shows a toast in the live region, then auto-dismisses it', () => {
    render(
      <ToastProvider>
        <Trigger message="Copied" />
      </ToastProvider>,
    )

    fireEvent.click(screen.getByText('show Copied'))
    const toast = screen.getByText('Copied')
    expect(toast).toBeInTheDocument()
    expect(toast.closest('[aria-live="polite"]')).not.toBeNull()

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1))
    expect(screen.getByText('Copied')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
  })

  it('keeps at most 3 toasts, dropping the oldest', () => {
    render(
      <ToastProvider>
        {['one', 'two', 'three', 'four'].map((m) => (
          <Trigger key={m} message={m} />
        ))}
      </ToastProvider>,
    )

    for (const m of ['one', 'two', 'three', 'four']) fireEvent.click(screen.getByText(`show ${m}`))

    expect(screen.getAllByRole('button', { name: 'Dismiss' })).toHaveLength(MAX_TOASTS)
    expect(screen.queryByText('one')).not.toBeInTheDocument()
    expect(screen.getByText('four')).toBeInTheDocument()
  })

  it('closes a toast early with its Dismiss button', () => {
    render(
      <ToastProvider>
        <Trigger message="Hello" />
      </ToastProvider>,
    )

    fireEvent.click(screen.getByText('show Hello'))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Hello')).not.toBeInTheDocument()
  })

  it('throws a clear error when used outside the provider', () => {
    // React logs the thrown error to the console; silence it for this test.
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Trigger message="x" />)).toThrow(/inside <ToastProvider>/)
    spy.mockRestore()
  })
})

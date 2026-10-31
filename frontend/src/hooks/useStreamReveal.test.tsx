import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FADE_MS, revealDuration, useStreamReveal } from './useStreamReveal.ts'
import ResultView from '../components/ResultView.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'

// Fake timers also fake requestAnimationFrame, so advanceTimersByTime(500) runs half a second of
// animation frames instantly.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'performance'],
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const SHORT = 'Role: You are a helpful assistant.\n\nTask: Write a short poem about the sea.'
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))

describe('useStreamReveal', () => {
  it('reveals over time and ends with the full text', () => {
    const { result } = renderHook(() => useStreamReveal(SHORT, true))
    expect(result.current.shown).toBe(0)

    advance(200)
    expect(result.current.shown).toBeGreaterThan(0)
    expect(result.current.shown).toBeLessThan(SHORT.length)
    expect(result.current.done).toBe(false)

    advance(revealDuration(20) + FADE_MS + 100)
    expect(result.current).toMatchObject({ shown: SHORT.length, settled: SHORT.length, done: true })
  })

  it('a long prompt still finishes within the 2 s cap', () => {
    const long = 'word '.repeat(2000)
    expect(revealDuration(2000)).toBe(2000)
    const { result } = renderHook(() => useStreamReveal(long, true))
    advance(2000 + FADE_MS + 100)
    expect(result.current.done).toBe(true)
  })

  it('shows everything at once when the OS asks for reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
    const { result } = renderHook(() => useStreamReveal(SHORT, true))
    expect(result.current).toMatchObject({ shown: SHORT.length, done: true })
  })

  it('does nothing when not playing (a prompt reopened from Recent)', () => {
    const { result } = renderHook(() => useStreamReveal(SHORT, false))
    expect(result.current).toMatchObject({ shown: SHORT.length, done: true })
  })

  it('finish() shows everything immediately', () => {
    const { result } = renderHook(() => useStreamReveal(SHORT, true))
    advance(100)
    act(() => result.current.finish())
    expect(result.current.done).toBe(true)
    advance(500) // the animation loop doesn't take it back
    expect(result.current.shown).toBe(SHORT.length)
  })

  it('a new text mid-reveal starts again from the beginning', () => {
    const { result, rerender } = renderHook(({ text }) => useStreamReveal(text, true), {
      initialProps: { text: SHORT },
    })
    advance(300)
    rerender({ text: 'A completely different prompt for another task.' })
    expect(result.current.shown).toBe(0)
    advance(3000)
    expect(result.current).toMatchObject({ shown: 47, done: true })
  })
})

describe('ResultView reveal', () => {
  function renderPanel(reveal: boolean) {
    return render(
      <ToastProvider>
        <ResultView prompt={SHORT} loading={false} onStartOver={() => {}} reveal={reveal} />
      </ToastProvider>,
    )
  }
  const panel = () => document.getElementById('prompt')!
  const body = () => screen.getByRole('region', { name: 'Generated prompt' })

  it('is busy while revealing, then shows the full text', () => {
    renderPanel(true)
    expect(panel()).toHaveAttribute('aria-busy', 'true')
    advance(3000)
    expect(panel()).toHaveAttribute('aria-busy', 'false')
    expect(body()).toHaveTextContent(/Task: Write a short poem about the sea\./)
  })

  it('Esc and a click both finish the reveal', () => {
    renderPanel(true)
    advance(100)
    fireEvent.keyDown(body(), { key: 'Escape' })
    expect(panel()).toHaveAttribute('aria-busy', 'false')

    renderPanel(true)
    advance(100)
    fireEvent.mouseDown(screen.getAllByRole('region', { name: 'Generated prompt' }).at(-1)!)
    expect(screen.getAllByRole('region', { name: 'Generated prompt' }).at(-1)).toHaveTextContent(/sea\./)
  })

  it('Copy gives the full prompt even mid-reveal', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    renderPanel(true)
    advance(50)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy' })))
    expect(writeText).toHaveBeenCalledWith(SHORT)
  })

  it('a prompt from Recent (reveal off) shows at once', () => {
    renderPanel(false)
    expect(panel()).toHaveAttribute('aria-busy', 'false')
    expect(body()).toHaveTextContent(/sea\./)
    expect(document.querySelectorAll('.reveal-chunk')).toHaveLength(0)
  })

  it('keeps the page small: only the newest words are separate elements', () => {
    render(
      <ToastProvider>
        <ResultView prompt={'word '.repeat(600)} loading={false} onStartOver={() => {}} reveal />
      </ToastProvider>,
    )
    advance(1200)
    expect(document.querySelectorAll('.reveal-chunk').length).toBeLessThan(150)
  })
})

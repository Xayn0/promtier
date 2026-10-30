import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import TextMode from './TextMode.tsx'
import { TEXT_CHIPS } from '../content/examples.ts'
import { DRAFT_SAVE_DELAY_MS } from '../hooks/useDraft.ts'

function setup(props: Partial<Parameters<typeof TextMode>[0]> = {}) {
  const onSubmit = vi.fn()
  const { unmount } = render(<TextMode onSubmit={onSubmit} loading={false} error={null} {...props} />)
  const box = screen.getByLabelText('Describe what you want the AI to do') as HTMLTextAreaElement
  return { onSubmit, box, unmount }
}

describe('TextMode (Free text)', () => {
  it('submits with Ctrl+Enter and Cmd+Enter, but plain Enter is a new line', () => {
    const { onSubmit, box } = setup()
    fireEvent.change(box, { target: { value: '  Write a haiku  ' } })

    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()

    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(2)
    // The text is trimmed before it's sent.
    expect(onSubmit).toHaveBeenCalledWith({ mode: 'text', text: 'Write a haiku' })
  })

  it("doesn't submit an empty box with the shortcut", () => {
    const { onSubmit, box } = setup()
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('fills the box from a chip and focuses it, then hides the chips', async () => {
    const { box } = setup()
    const chip = TEXT_CHIPS[0]

    fireEvent.click(screen.getByRole('button', { name: chip.chip }))
    // fill() focuses on the next animation frame; let it run.
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

    expect(box.value).toBe(chip.prefill)
    expect(box).toHaveFocus()
    expect(screen.queryByRole('button', { name: chip.chip })).not.toBeInTheDocument()
  })

  it('saves the draft after a pause and restores it on the next visit', () => {
    vi.useFakeTimers()
    const first = setup()
    fireEvent.change(first.box, { target: { value: 'My unsent idea' } })
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_DELAY_MS))
    vi.useRealTimers()
    expect(window.localStorage.getItem('promtier:draft:text')).toBe('My unsent idea')

    // "Refresh": unmount and mount again.
    first.unmount()
    const second = setup()
    expect(second.box.value).toBe('My unsent idea')
  })

  it('Clear empties the box and the saved draft', () => {
    vi.useFakeTimers()
    const { box } = setup()
    fireEvent.change(box, { target: { value: 'Something' } })
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_DELAY_MS))

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_DELAY_MS))
    vi.useRealTimers()

    expect(box.value).toBe('')
    expect(window.localStorage.getItem('promtier:draft:text')).toBeNull()
  })
})

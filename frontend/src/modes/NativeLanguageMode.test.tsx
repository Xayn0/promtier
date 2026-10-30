import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NativeLanguageMode from './NativeLanguageMode.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'
import { ApiError, translate } from '../api/client.ts'
import { DRAFT_SAVE_DELAY_MS } from '../hooks/useDraft.ts'

// vi.mock replaces a whole module for this test file: here translate() becomes a fake whose
// answer each test sets, so no request is sent. vi.mocked() just gives the fake its types.
vi.mock('../api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client.ts')>()),
  translate: vi.fn(),
}))
const translateMock = vi.mocked(translate)

afterEach(() => {
  vi.clearAllMocks()
})

const GERMAN_LABEL = 'Describe what you want, in German'
const ENGLISH_LABEL = "English version, edit if anything's off"

function setup(onSubmit = vi.fn().mockResolvedValue(true)) {
  render(
    <ToastProvider>
      <NativeLanguageMode onSubmit={onSubmit} loading={false} error={null} />
    </ToastProvider>,
  )
  return { onSubmit }
}

async function writeAndTranslate(german: string) {
  fireEvent.change(screen.getByLabelText(GERMAN_LABEL), { target: { value: german } })
  // act() with an async function waits for the awaited translate() and the re-render after it.
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Translate to English' })))
}

describe('NativeLanguageMode (Your language)', () => {
  it('offers German, with Arabic shown but disabled', () => {
    setup()
    expect(screen.getByRole('radio', { name: /German/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Arabic/ })).toBeDisabled()
    expect(screen.getByText('Coming soon')).toBeInTheDocument()
  })

  it('marks the German box as German, left-to-right, with spellcheck', () => {
    setup()
    const box = screen.getByLabelText(GERMAN_LABEL)
    expect(box).toHaveAttribute('lang', 'de')
    expect(box).toHaveAttribute('dir', 'ltr')
    expect(box).toHaveAttribute('spellcheck', 'true')
  })

  it('translates, lets the English be edited, then generates from the English', async () => {
    translateMock.mockResolvedValue({ english: 'Plan a party' })
    const { onSubmit } = setup()

    await writeAndTranslate('Plane eine Party')
    expect(translateMock).toHaveBeenCalledWith({ text: 'Plane eine Party', language: 'de' })

    const english = screen.getByLabelText(ENGLISH_LABEL)
    expect(english).toHaveValue('Plan a party')
    expect(english).toHaveAttribute('lang', 'en')
    expect(english).toHaveAttribute('dir', 'ltr')

    fireEvent.change(english, { target: { value: 'Plan a surprise party' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Generate prompt' })))
    expect(onSubmit).toHaveBeenCalledWith({ mode: 'native', text: 'Plan a surprise party', language: 'de' })
    expect(screen.getByRole('button', { name: 'Generate again' })).toBeInTheDocument()
  })

  it('a translate error shows inline and as a toast, and keeps the German text', async () => {
    translateMock.mockRejectedValue(new ApiError('upstream', 'The AI is not answering', 502))
    setup()

    await writeAndTranslate('Hallo')

    // The friendly copy for 'upstream' from content/errors.ts, inline + in the toast.
    expect(screen.getAllByText(/The AI didn't answer properly/)).toHaveLength(2)
    expect(screen.getByLabelText(GERMAN_LABEL)).toHaveValue('Hallo')
  })

  it('a generate error stays on the English step with the text kept', async () => {
    translateMock.mockResolvedValue({ english: 'Plan a party' })
    setup(vi.fn().mockResolvedValue(false))

    await writeAndTranslate('Plane eine Party')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Generate prompt' })))

    expect(screen.getByLabelText(ENGLISH_LABEL)).toHaveValue('Plan a party')
    expect(screen.getByRole('button', { name: 'Generate prompt' })).toBeEnabled()
  })

  it('Back returns to the German text', async () => {
    translateMock.mockResolvedValue({ english: 'Hi' })
    setup()
    await writeAndTranslate('Hallo')

    fireEvent.click(screen.getByRole('button', { name: /Back to German/ }))
    expect(screen.getByLabelText(GERMAN_LABEL)).toHaveValue('Hallo')
  })

  it('saves the German draft under its own key', () => {
    vi.useFakeTimers()
    setup()
    fireEvent.change(screen.getByLabelText(GERMAN_LABEL), { target: { value: 'Mein Entwurf' } })
    act(() => vi.advanceTimersByTime(DRAFT_SAVE_DELAY_MS))
    vi.useRealTimers()
    expect(window.localStorage.getItem('promtier:draft:native:de')).toBe('Mein Entwurf')
    expect(window.localStorage.getItem('promtier:draft:text')).toBeNull()
  })
})

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useGenerate } from './useGenerate.ts'

// A fake fetch whose replies the test releases one by one, in any order, to recreate a slow
// request being overtaken by a newer one.
function controllableFetch() {
  const pending: { body: Record<string, unknown>; reply: (prompt: string) => void; fail: () => void }[] = []
  const fetchMock = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((resolve) => {
        pending.push({
          body: JSON.parse(String(init.body)),
          reply: (prompt) =>
            resolve(new Response(JSON.stringify({ prompt }), { headers: { 'Content-Type': 'application/json' } })),
          fail: () =>
            resolve(new Response(JSON.stringify({ error: { code: 'upstream', message: 'x' } }), { status: 502 })),
        })
      }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return pending
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useGenerate', () => {
  it('shows the prompt and reports success', async () => {
    const pending = controllableFetch()
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useGenerate({ onSuccess }))

    let ok: Promise<boolean> | undefined
    act(() => {
      ok = result.current.submit({ mode: 'text', text: 'An email' })
    })
    expect(result.current.loading).toBe(true)

    await act(async () => pending[0].reply('The prompt'))
    await expect(ok).resolves.toBe(true)
    expect(result.current).toMatchObject({ prompt: 'The prompt', loading: false, fresh: true, failure: null })
    expect(result.current.lastRequest).toEqual({ mode: 'text', text: 'An email' })
    expect(onSuccess).toHaveBeenCalledWith({ mode: 'text', text: 'An email' }, 'The prompt')
  })

  it('ignores an older reply that arrives after a newer request was sent', async () => {
    const pending = controllableFetch()
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useGenerate({ onSuccess }))

    let first: Promise<boolean> | undefined
    let second: Promise<boolean> | undefined
    act(() => {
      first = result.current.submit({ mode: 'text', text: 'old' })
    })
    act(() => {
      second = result.current.submit({ mode: 'mcq', goal: 'new' })
    })

    // The newer request answers first...
    await act(async () => pending[1].reply('new prompt'))
    await expect(second).resolves.toBe(true)
    // ...then the old one lands, and must change nothing.
    await act(async () => pending[0].reply('old prompt'))
    await expect(first).resolves.toBe(false)

    expect(result.current.prompt).toBe('new prompt')
    expect(result.current.lastRequest).toEqual({ mode: 'mcq', goal: 'new' })
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('stays loading until the latest request finishes', async () => {
    const pending = controllableFetch()
    const onError = vi.fn()
    const { result } = renderHook(() => useGenerate({ onError }))

    act(() => {
      void result.current.submit({ mode: 'text', text: 'old' })
    })
    act(() => {
      void result.current.submit({ mode: 'text', text: 'new' })
    })

    // The superseded request fails: no error shown, still loading for the newer one.
    await act(async () => pending[0].fail())
    expect(result.current).toMatchObject({ loading: true, failure: null, prompt: null })
    expect(onError).not.toHaveBeenCalled()

    await act(async () => pending[1].fail())
    expect(result.current.loading).toBe(false)
    expect(result.current.failure).toMatchObject({ code: 'upstream', retry: true })
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('shows a reopened prompt without a request behind it, and resets', () => {
    const { result } = renderHook(() => useGenerate())

    act(() => result.current.show('saved prompt'))
    expect(result.current).toMatchObject({ prompt: 'saved prompt', fresh: false, lastRequest: null })

    act(() => result.current.reset())
    expect(result.current).toMatchObject({ prompt: null, failure: null, lastRequest: null })
  })
})

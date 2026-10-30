import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useModeParam } from './useModeParam.ts'

// renderHook runs a hook inside a tiny test component; result.current is what it returned
// on the latest render. act() wraps anything that updates state, so React finishes
// re-rendering before the next line checks the result.

function setUrl(path: string) {
  window.history.replaceState(null, '', path)
}

afterEach(() => setUrl('/'))

describe('useModeParam', () => {
  it('reads a valid mode from ?mode=', () => {
    setUrl('/?mode=mcq')
    const { result } = renderHook(() => useModeParam())
    expect(result.current[0]).toBe('mcq')
  })

  it('falls back to text when the param is missing or invalid', () => {
    setUrl('/')
    expect(renderHook(() => useModeParam()).result.current[0]).toBe('text')
    setUrl('/?mode=poem')
    expect(renderHook(() => useModeParam()).result.current[0]).toBe('text')
  })

  it('writes the mode to the URL without adding a history entry', () => {
    setUrl('/?utm=x#examples')
    const before = window.history.length
    const { result } = renderHook(() => useModeParam())

    act(() => result.current[1]('native'))

    expect(result.current[0]).toBe('native')
    expect(window.location.search).toBe('?utm=x&mode=native')
    expect(window.location.hash).toBe('#examples')
    expect(window.history.length).toBe(before)
  })

  it('follows the URL on popstate (Back/Forward)', () => {
    setUrl('/?mode=text')
    const { result } = renderHook(() => useModeParam())

    act(() => {
      setUrl('/?mode=hybrid')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(result.current[0]).toBe('hybrid')
  })
})

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MAX_RECENT, useRecentPrompts } from './useRecentPrompts.ts'

function addMany(add: ReturnType<typeof useRecentPrompts>['add'], count: number) {
  for (let i = 1; i <= count; i++) add({ mode: 'text', input: `input ${i}`, prompt: `prompt ${i}` })
}

describe('useRecentPrompts', () => {
  it('keeps the newest 10, newest first', () => {
    const { result } = renderHook(() => useRecentPrompts())

    act(() => addMany(result.current.add, 12))

    expect(result.current.items).toHaveLength(MAX_RECENT)
    expect(result.current.items[0].prompt).toBe('prompt 12')
    expect(result.current.items.at(-1)?.prompt).toBe('prompt 3')
  })

  it('survives a reload (a fresh hook reads what was saved)', () => {
    const first = renderHook(() => useRecentPrompts())
    act(() => addMany(first.result.current.add, 2))

    const second = renderHook(() => useRecentPrompts())
    expect(second.result.current.items.map((i) => i.inputSnippet)).toEqual(['input 2', 'input 1'])
  })

  it('stores only a one-line snippet of long input', () => {
    const { result } = renderHook(() => useRecentPrompts())
    act(() => result.current.add({ mode: 'text', input: `line one\n${'x'.repeat(300)}`, prompt: 'p' }))

    const { inputSnippet } = result.current.items[0]
    expect(inputSnippet.length).toBeLessThanOrEqual(120)
    expect(inputSnippet.startsWith('line one x')).toBe(true)
    expect(inputSnippet.endsWith('…')).toBe(true)
  })

  it('clears everything', () => {
    const { result } = renderHook(() => useRecentPrompts())
    act(() => addMany(result.current.add, 3))
    act(() => result.current.clear())

    expect(result.current.items).toEqual([])
    expect(renderHook(() => useRecentPrompts()).result.current.items).toEqual([])
  })

  it('ignores stored entries with the wrong shape', () => {
    const good = { id: 'a', mode: 'text', inputSnippet: 'hi', prompt: 'p', createdAt: 1 }
    window.localStorage.setItem(
      'promtier:recent-prompts',
      JSON.stringify([good, { id: 'b', mode: 'poem' }, 'junk', { ...good, id: 'c', createdAt: 'yesterday' }]),
    )

    const { result } = renderHook(() => useRecentPrompts())
    expect(result.current.items.map((i) => i.id)).toEqual(['a'])
  })
})

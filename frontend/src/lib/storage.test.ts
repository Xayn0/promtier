import { afterEach, describe, expect, it, vi } from 'vitest'
import { readItem, readJson, removeItem, writeItem, writeJson } from './storage.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('storage', () => {
  it('saves and reads strings and JSON under the promtier: prefix', () => {
    expect(writeItem('a', 'hello')).toBe(true)
    expect(readItem('a')).toBe('hello')
    expect(window.localStorage.getItem('promtier:a')).toBe('hello')

    writeJson('list', [1, 2])
    expect(readJson('list', [])).toEqual([1, 2])

    removeItem('a')
    expect(readItem('a')).toBeNull()
  })

  it('returns the fallback for missing keys and bad JSON', () => {
    expect(readJson('missing', 'fallback')).toBe('fallback')
    window.localStorage.setItem('promtier:broken', '{not json')
    expect(readJson('broken', [])).toEqual([])
  })

  // What private browsing or blocked site data looks like: every call throws.
  it('keeps working when localStorage throws', () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)

    expect(readItem('a')).toBeNull()
    expect(readJson('a', 42)).toBe(42)
    expect(writeItem('a', 'x')).toBe(false)
    expect(writeJson('a', [1])).toBe(false)
    expect(() => removeItem('a')).not.toThrow()
  })
})

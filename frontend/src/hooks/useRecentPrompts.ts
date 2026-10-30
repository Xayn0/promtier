import { useCallback, useEffect, useState } from 'react'
import { MODES, type Mode } from '../types.ts'
import { readJson, storageKey, writeJson } from '../lib/storage.ts'
import { snippet } from '../lib/text.ts'

// The last 10 generated prompts, kept in this browser's localStorage only (the plan: nothing is
// stored on our side). Newest first. Only a snippet of the input is kept, enough to recognise it.

const HISTORY_KEY = 'recent-prompts'
export const MAX_RECENT = 10

export interface RecentPrompt {
  id: string
  mode: Mode
  inputSnippet: string
  prompt: string
  createdAt: number // milliseconds since 1970 (Date.now())
}

// Stored data is outside our control (older app versions, hand edits), so keep only entries
// that have exactly the shape we expect instead of trusting it.
function isRecentPrompt(value: unknown): value is RecentPrompt {
  const v = value as RecentPrompt | null
  return (
    typeof v?.id === 'string' &&
    MODES.includes(v.mode) &&
    typeof v.inputSnippet === 'string' &&
    typeof v.prompt === 'string' &&
    typeof v.createdAt === 'number'
  )
}

function load(): RecentPrompt[] {
  const stored = readJson<unknown>(HISTORY_KEY, [])
  return Array.isArray(stored) ? stored.filter(isRecentPrompt).slice(0, MAX_RECENT) : []
}

// Not crypto.randomUUID(): that only exists on https or localhost, and the dev server is also
// opened over plain http on a phone. These ids only need to be unique in a list of 10.
function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function useRecentPrompts() {
  const [items, setItems] = useState<RecentPrompt[]>(load)

  // The browser fires `storage` in *other* tabs when one tab changes localStorage, so two open
  // Promtier tabs show the same list.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === storageKey(HISTORY_KEY)) setItems(load())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const add = useCallback((entry: { mode: Mode; input: string; prompt: string }) => {
    const item: RecentPrompt = {
      id: newId(),
      mode: entry.mode,
      inputSnippet: snippet(entry.input),
      prompt: entry.prompt,
      createdAt: Date.now(),
    }
    // Saving inside the updater keeps storage and state in step. (React's StrictMode may run an
    // updater twice in development; writing the same list twice is harmless.)
    setItems((current) => {
      const next = [item, ...current].slice(0, MAX_RECENT)
      writeJson(HISTORY_KEY, next)
      return next
    })
  }, [])

  const clear = useCallback(() => {
    writeJson(HISTORY_KEY, [])
    setItems([])
  }, [])

  return { items, add, clear }
}

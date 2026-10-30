import { useEffect, useState } from 'react'
import { readItem, removeItem, writeItem } from '../lib/storage.ts'

// Keeps a text box's unsent text in localStorage, so a refresh or a closed tab doesn't lose it
// (the plan's "draft persistence"). The draft is kept after generating too, because people
// usually tweak and generate again; the Clear button and "Start over" remove it.
// Each box has its own key: Free text, the Multiple choice goal, and one per language in
// "Your language".

export const TEXT_DRAFT_KEY = 'draft:text'
export const MCQ_GOAL_DRAFT_KEY = 'draft:mcq:goal'
export const nativeDraftKey = (language: string) => `draft:native:${language}`
export const DRAFT_SAVE_DELAY_MS = 300

export function clearDraft(key: string): void {
  removeItem(key)
}

// `initialText` wins over the saved draft (an example card or chip was just picked).
// The key is read once, on mount; App remounts the form (a new `key` prop) to switch drafts.
export function useDraft(key: string, initialText = ''): [string, (text: string) => void] {
  const [text, setText] = useState(() => initialText || readItem(key) || '')

  // Debounced save: every keystroke restarts a 300 ms timer, and only when typing pauses does the
  // write happen. The cleanup function (returned below) cancels the previous timer each time
  // `text` changes, and also on unmount, so a "Start over" clear isn't undone by a late save.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text) writeItem(key, text)
      else removeItem(key)
    }, DRAFT_SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [key, text])

  return [text, setText]
}

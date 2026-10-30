import { useEffect, useState } from 'react'
import { readItem, removeItem, writeItem } from '../lib/storage.ts'

// Keeps the Free text box's unsent text in localStorage, so a refresh or a closed tab doesn't
// lose it (the plan's "draft persistence"). The draft is kept after generating too, because
// people usually tweak and generate again; the Clear button and "Start over" remove it.

const DRAFT_KEY = 'draft:text'
export const DRAFT_SAVE_DELAY_MS = 300

export function clearDraft(): void {
  removeItem(DRAFT_KEY)
}

// `initialText` wins over the saved draft (an example card or chip was just picked).
export function useDraft(initialText = ''): [string, (text: string) => void] {
  const [text, setText] = useState(() => initialText || readItem(DRAFT_KEY) || '')

  // Debounced save: every keystroke restarts a 300 ms timer, and only when typing pauses does the
  // write happen. The cleanup function (returned below) cancels the previous timer each time
  // `text` changes, and also on unmount, so a "Start over" clear isn't undone by a late save.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text) writeItem(DRAFT_KEY, text)
      else removeItem(DRAFT_KEY)
    }, DRAFT_SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])

  return [text, setText]
}

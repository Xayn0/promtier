import { useEffect, useState } from 'react'
import { readItem, removeItem, writeItem } from '../lib/storage.ts'

// Keeps a text box's unsent text in localStorage, so a refresh or a closed tab doesn't lose it
// (the plan's "draft persistence"). The draft is kept after generating too, because people
// usually tweak and generate again; the Clear button and "Start over" remove it.
// Each box has its own key: Free text, the Multiple choice goal, and one per language in
// "Your language" and in Hybrid.

export const TEXT_DRAFT_KEY = 'draft:text'
export const MCQ_GOAL_DRAFT_KEY = 'draft:mcq:goal'
export const nativeDraftKey = (language: string) => `draft:native:${language}`
export const hybridDraftKey = (language: string) => `draft:hybrid:${language}`
export const DRAFT_SAVE_DELAY_MS = 300

export function clearDraft(key: string): void {
  removeItem(key)
}

// `initialText` wins over the saved draft (an example card or chip was just picked).
// When `key` changes (e.g. Hybrid switching between English and German), the draft saved under
// the new key is loaded.
export function useDraft(key: string, initialText = ''): [string, (text: string) => void] {
  const [draft, setDraft] = useState(() => ({ key, text: initialText || readItem(key) || '' }))

  // Adjusting state while rendering, when a prop changed: React's recommended alternative to an
  // effect for this. React re-renders straight away with the new draft, before showing anything.
  if (draft.key !== key) setDraft({ key, text: readItem(key) || '' })
  const text = draft.key === key ? draft.text : ''

  // Debounced save: every keystroke restarts a 300 ms timer, and only when typing pauses does the
  // write happen. The cleanup function (returned below) cancels the previous timer each time
  // `text` changes, and also on unmount, so a "Start over" clear isn't undone by a late save.
  useEffect(() => {
    if (draft.key !== key) return
    const timer = setTimeout(() => {
      if (draft.text) writeItem(key, draft.text)
      else removeItem(key)
    }, DRAFT_SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [key, draft])

  return [text, (next: string) => setDraft({ key, text: next })]
}

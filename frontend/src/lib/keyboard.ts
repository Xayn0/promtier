import type { KeyboardEvent } from 'react'

// Ctrl+Enter (Windows/Linux) or ⌘+Enter (Mac) submits a text box; plain Enter stays a new line.
// `e.key` is the key's name; ctrlKey/metaKey say whether Ctrl or ⌘ (the "Meta" key) was held.
// isComposing is true while an input method (e.g. for Chinese or Japanese) is still building a
// character: Enter then belongs to it, not to us.
export function isSubmitShortcut(e: KeyboardEvent): boolean {
  return e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing
}

// "Ctrl" on Windows/Linux, "⌘" on Mac, for keyboard-shortcut hints.
export function modKeyLabel(): string {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent
  return /Mac|iPhone|iPad/i.test(platform) ? '⌘' : 'Ctrl'
}

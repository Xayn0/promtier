// Small text helpers shared by the input and the result panel.

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

// The first `max` characters on one line, with an ellipsis if it was cut.
export function snippet(text: string, max = 120): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? `${oneLine.slice(0, max - 1).trimEnd()}…` : oneLine
}

// "Ctrl" on Windows/Linux, "⌘" on Mac, for keyboard-shortcut hints.
export function modKeyLabel(): string {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent
  return /Mac|iPhone|iPad/i.test(platform) ? '⌘' : 'Ctrl'
}

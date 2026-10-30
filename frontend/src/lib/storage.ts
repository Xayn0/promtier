// A safe wrapper around localStorage, the browser's small key-value store (strings only, about
// 5 MB per site). Whatever is saved there survives a refresh and stays on this device only;
// nothing in it is sent to our server.
//
// Every call is wrapped in try/catch because localStorage can throw: Safari's private mode and
// some privacy settings block it entirely, and a full store throws on write. Promtier must keep
// working then, just without remembering anything, so failures are swallowed here and callers
// get the fallback value instead.

const PREFIX = 'promtier:'

export function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

// Returns false if the write failed, for callers that care (most don't).
export function writeItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(PREFIX + key, value)
    return true
  } catch {
    return false
  }
}

export function removeItem(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key)
  } catch {
    // nothing to do
  }
}

// JSON on top of the string API. Anything unreadable (bad JSON, blocked storage) gives `fallback`.
// The stored data could be from an older version of the app or edited by hand, so callers should
// still check its shape (see useRecentPrompts).
export function readJson<T>(key: string, fallback: T): T {
  const raw = readItem(key)
  if (raw === null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown): boolean {
  return writeItem(key, JSON.stringify(value))
}

// The full localStorage key for `key`, for matching the browser's `storage` event.
export function storageKey(key: string): string {
  return PREFIX + key
}

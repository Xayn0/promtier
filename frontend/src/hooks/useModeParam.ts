import { useCallback, useEffect, useState } from 'react'
import { MODES, type Mode } from '../types.ts'

// A custom hook is just a function whose name starts with `use` and that calls other hooks.
// It lets a component share stateful logic without caring how it works: App only sees
// `const [mode, setMode] = useModeParam()`, exactly like useState.
//
// This one keeps the selected mode in the URL (?mode=mcq), so a refresh or a shared link
// opens the same tab. There's no router library; the browser's History API is enough.

const PARAM = 'mode'
const FALLBACK: Mode = 'text'

function isMode(value: string | null): value is Mode {
  return MODES.includes(value as Mode)
}

export function readModeParam(): Mode {
  const value = new URLSearchParams(window.location.search).get(PARAM)
  return isMode(value) ? value : FALLBACK
}

export function useModeParam(): [Mode, (mode: Mode) => void] {
  // Passing a function to useState reads the URL once, on the first render only.
  const [mode, setModeState] = useState<Mode>(readModeParam)

  const setMode = useCallback((next: Mode) => {
    setModeState(next)
    const url = new URL(window.location.href)
    url.searchParams.set(PARAM, next)
    // replaceState changes the address bar without adding a history entry, so switching tabs
    // doesn't fill the Back button with every click. It keeps the #hash and other params.
    window.history.replaceState(window.history.state, '', url)
  }, [])

  // popstate fires when the user goes Back/Forward to an entry with a different URL.
  // Re-read the mode from it so the tabs match the address bar.
  useEffect(() => {
    const onPopState = () => setModeState(readModeParam())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  return [mode, setMode]
}

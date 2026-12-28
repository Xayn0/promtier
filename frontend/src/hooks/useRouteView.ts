import { useCallback, useEffect, useState } from 'react'

// Lightweight History API switcher between the anonymous prompt app (`/`) and the Developer
// Console (`/developers`). Keeps the bundle router-free and preserves Back/Forward navigation.

export type RouteView = 'app' | 'developers'

export function readRouteView(pathname: string = window.location.pathname): RouteView {
  return pathname === '/developers' || pathname.startsWith('/developers/') ? 'developers' : 'app'
}

export function useRouteView(): [RouteView, (next: RouteView) => void] {
  const [view, setView] = useState<RouteView>(() => readRouteView())

  const navigate = useCallback((next: RouteView) => {
    setView(next)
    const targetPath = next === 'developers' ? '/developers' : '/'
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath)
    }
    window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    const onPopState = () => setView(readRouteView())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  return [view, navigate]
}

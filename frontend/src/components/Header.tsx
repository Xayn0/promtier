import type { MouseEvent } from 'react'
import type { RouteView } from '../hooks/useRouteView.ts'
import Badge from './ui/Badge.tsx'

// Plain #anchors for sections on the anonymous prompt page (no router library needed).
// index.css makes the jump scroll smoothly and leaves room for this sticky header.
const APP_NAV_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#examples', label: 'Examples' },
]

interface HeaderProps {
  view?: RouteView
  onNavigate?: (view: RouteView) => void
}

function isPlainLeftClick(e: MouseEvent<HTMLAnchorElement>): boolean {
  return !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0
}

export default function Header({ view = 'app', onNavigate }: HeaderProps) {
  function navigateTo(e: MouseEvent<HTMLAnchorElement>, target: RouteView) {
    if (!onNavigate || !isPlainLeftClick(e)) return
    e.preventDefault()
    onNavigate(target)
  }

  return (
    <header className="sticky top-0 z-10 border-b border-line bg-header">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        <a
          href="/"
          onClick={view === 'developers' ? (e) => navigateTo(e, 'app') : undefined}
          className="flex min-h-control shrink-0 items-center gap-2 rounded-sm sm:gap-2.5"
        >
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-sm bg-accent font-serif text-base font-bold text-on-accent"
          >
            P
          </span>
          <span className="font-serif text-lg font-semibold tracking-tight sm:text-xl">Promtier</span>
          <span className="hidden sm:inline-flex">
            <Badge>Beta</Badge>
          </span>
        </a>
        {/* Always visible: compact on phones, roomier from sm up. */}
        <nav className="flex items-center" aria-label="Main">
          {view === 'app' ? (
            <>
              {APP_NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex min-h-control items-center rounded-sm px-1.5 text-xs whitespace-nowrap text-fg-muted hover:text-fg min-[400px]:px-2 min-[400px]:text-[13px] sm:px-3 sm:text-sm"
                >
                  {link.label}
                </a>
              ))}
              <a
                href="/developers"
                onClick={(e) => navigateTo(e, 'developers')}
                className="flex min-h-control items-center rounded-sm px-1.5 text-xs whitespace-nowrap text-fg-muted hover:text-fg min-[400px]:px-2 min-[400px]:text-[13px] sm:px-3 sm:text-sm"
              >
                Developers
              </a>
            </>
          ) : (
            <>
              <a
                href="/"
                onClick={(e) => navigateTo(e, 'app')}
                className="flex min-h-control items-center rounded-sm px-2 text-[13px] whitespace-nowrap text-fg-muted hover:text-fg sm:px-3 sm:text-sm"
              >
                Prompt app
              </a>
              <a
                href="/developers"
                aria-current="page"
                onClick={(e) => navigateTo(e, 'developers')}
                className="flex min-h-control items-center rounded-sm px-2 text-[13px] font-medium whitespace-nowrap text-fg sm:px-3 sm:text-sm"
              >
                Developers
              </a>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}

import Badge from './ui/Badge.tsx'

// The nav links are plain #anchors to sections on this page (no router library needed).
// index.css makes the jump scroll smoothly and leaves room for this sticky header.
const NAV_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#examples', label: 'Examples' },
]

export default function Header() {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-header">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <a href="/" className="flex min-h-control shrink-0 items-center gap-2.5 rounded-sm">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-sm bg-accent font-serif text-base font-bold text-on-accent"
          >
            P
          </span>
          <span className="font-serif text-xl font-semibold tracking-tight">Promtier</span>
          <span className="hidden min-[400px]:inline-flex">
            <Badge>Beta</Badge>
          </span>
        </a>
        {/* Always visible: compact on phones (smaller padding), roomier from sm up. */}
        <nav className="flex items-center" aria-label="Main">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="flex min-h-control items-center rounded-sm px-2 text-[13px] whitespace-nowrap text-fg-muted hover:text-fg sm:px-3 sm:text-sm"
            >
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  )
}

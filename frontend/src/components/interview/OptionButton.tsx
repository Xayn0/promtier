import type { ReactNode } from 'react'

interface OptionButtonProps {
  selected: boolean
  onClick: () => void
  // The number key (1-8) that also picks it; shown as a small badge.
  shortcut?: number
  // 'radio' for single choice (one of many), 'checkbox' for multi (any number).
  role: 'radio' | 'checkbox'
  children: ReactNode
}

// One answer option. The selected style is the board's: accent border on the #3A2D20 fill
// (the `selected` colour token).
export default function OptionButton({ selected, onClick, shortcut, role, children }: OptionButtonProps) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onClick}
      className={`flex min-h-control w-full items-center gap-3 rounded-option border px-4 py-2.5 text-start text-sm transition-colors ${
        selected
          ? 'border-accent bg-selected text-fg'
          : 'border-line-strong text-fg-muted hover:bg-surface-raised hover:text-fg'
      }`}
    >
      {shortcut !== undefined && (
        <span
          aria-hidden="true"
          className={`flex size-6 shrink-0 items-center justify-center rounded-sm border text-xs ${
            selected ? 'border-accent text-accent' : 'border-line-strong text-fg-subtle'
          }`}
        >
          {shortcut}
        </span>
      )}
      <span className="flex-1">{children}</span>
    </button>
  )
}

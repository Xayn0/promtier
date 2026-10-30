import { useState } from 'react'
import type { RecentPrompt } from '../hooks/useRecentPrompts.ts'
import { MODE_LABELS } from '../content/modes.ts'
import TextButton from './ui/TextButton.tsx'

interface RecentPromptsProps {
  items: RecentPrompt[]
  onOpen: (item: RecentPrompt) => void
  onClear: () => void
}

// "5 min ago", "yesterday": Intl.RelativeTimeFormat is built into the browser and words these
// for us. numeric: 'auto' allows "yesterday" instead of "1 day ago".
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
function timeAgo(createdAt: number, now = Date.now()): string {
  const minutes = Math.round((createdAt - now) / 60_000)
  if (minutes > -1) return 'just now'
  if (minutes > -60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours > -24) return relative.format(hours, 'hour')
  return relative.format(Math.round(hours / 24), 'day')
}

// The Recent list (data from hooks/useRecentPrompts.ts). Collapsed by default on phones, where
// it sits below the prompt panel; always open from lg up.
export default function RecentPrompts({ items, onOpen, onClear }: RecentPromptsProps) {
  const [open, setOpen] = useState(false)

  // The empty state: say what this box is for, so it isn't a mystery before the first prompt.
  if (items.length === 0) {
    return (
      <section
        aria-labelledby="recent-title"
        className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4 sm:p-6"
      >
        <h2 id="recent-title" className="text-[21px] leading-7">
          Recent
        </h2>
        <p className="text-sm text-fg-muted">
          No prompts yet. The last 10 you generate are kept here, in this browser only.
        </p>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="recent-title"
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-title" className="text-[21px] leading-7">
          Recent <span className="font-sans text-sm font-normal text-fg-subtle">({items.length})</span>
        </h2>
        {/* aria-expanded tells screen readers whether the list this button controls is open. */}
        <TextButton
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="recent-list"
          className="lg:hidden"
        >
          {open ? 'Hide' : 'Show'}
        </TextButton>
      </div>

      <div id="recent-list" className={`${open ? 'flex' : 'hidden'} flex-col gap-3 lg:flex`}>
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex min-h-control w-full flex-col gap-1 rounded-md border border-line bg-surface-sunken px-3 py-2.5 text-start transition-colors hover:border-line-strong hover:bg-surface-raised"
              >
                <span className="line-clamp-2 text-sm text-fg">{item.inputSnippet || '(no text)'}</span>
                <span className="text-xs text-fg-subtle">
                  {MODE_LABELS[item.mode]} · {timeAgo(item.createdAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-fg-subtle">Kept only in this browser. Promtier stores nothing on its servers.</p>
          <TextButton tone="danger" onClick={onClear}>
            Clear history
          </TextButton>
        </div>
      </div>
    </section>
  )
}

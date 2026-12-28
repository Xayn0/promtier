import { useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface TabItem<T extends string> {
  id: T
  label: ReactNode
}

interface TabsProps<T extends string> {
  label: string
  items: TabItem<T>[]
  value: T
  onChange: (value: T) => void
  idPrefix: string
  columnsClassName?: string
}

// A real tablist: arrow keys / Home / End move between tabs. Defaults to a 2x2 grid below sm
// and one 4-column row from sm up (for ModePicker); callers can pass columnsClassName for 2 or 3 tabs.
export default function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  idPrefix,
  columnsClassName = 'grid-cols-2 sm:grid-cols-4',
}: TabsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null
    if (next === null) return
    e.preventDefault()
    onChange(items[next].id)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`grid gap-1 rounded-option border border-line bg-surface-sunken p-1 ${columnsClassName}`}
    >
      {items.map((item, i) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`min-h-control rounded-sm px-2 text-sm font-medium transition-colors sm:px-3 ${
              selected ? 'bg-surface-raised text-fg' : 'text-fg-muted hover:bg-surface hover:text-fg'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

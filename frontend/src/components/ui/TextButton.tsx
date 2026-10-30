import type { ButtonHTMLAttributes } from 'react'

type Tone = 'neutral' | 'danger'

interface TextButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone // danger only colours the hover, for "Clear history"
  size?: 'sm' | 'xs'
}

const HOVER: Record<Tone, string> = {
  neutral: 'hover:text-fg',
  danger: 'hover:text-danger',
}

// A quiet, text-only button for small secondary actions: Clear, Edit, Change goal, Show/Hide.
// Still 44px tall (min-h-control) so it's easy to tap.
export default function TextButton({ tone = 'neutral', size = 'sm', className = '', ...props }: TextButtonProps) {
  return (
    <button
      type="button"
      className={`min-h-control shrink-0 rounded-sm px-3 text-fg-muted hover:bg-surface-raised disabled:opacity-50 ${
        size === 'xs' ? 'text-xs' : 'text-sm'
      } ${HOVER[tone]} ${className}`}
      {...props}
    />
  )
}

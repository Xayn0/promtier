import type { ReactNode } from 'react'

type Tone = 'neutral' | 'accent' | 'success' | 'danger'

const TONES: Record<Tone, string> = {
  neutral: 'border border-line-strong text-fg-muted',
  accent: 'bg-selected text-accent',
  success: 'border border-success/40 bg-surface-sunken text-success',
  danger: 'border border-danger/40 bg-surface-sunken text-danger',
}

export default function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-sm px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${TONES[tone]}`}
    >
      {children}
    </span>
  )
}

// A grey placeholder bar that pulses while content loads. Size it with className (e.g. w-9/12).
// It's aria-hidden: screen readers get a "Generating..." text from the parent instead.
// motion-safe: only animates if the user hasn't asked their OS to reduce motion.

type Tone = 'paper' | 'surface'

const TONES: Record<Tone, string> = {
  paper: 'bg-paper-line',
  surface: 'bg-surface-raised',
}

interface SkeletonProps {
  tone?: Tone
  className?: string
}

export default function Skeleton({ tone = 'surface', className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`h-3 rounded-sm motion-safe:animate-pulse ${TONES[tone]} ${className}`} />
}

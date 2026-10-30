import { useEffect, useRef } from 'react'

interface OtherFieldProps {
  value: string
  onChange: (value: string) => void
}

// The text box that appears under "Something else…". It takes focus as soon as it appears.
export default function OtherField({ value, onChange }: OtherFieldProps) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <input
      ref={ref}
      type="text"
      aria-label="Your own answer"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={500}
      placeholder="Type your own answer"
      className="min-h-control w-full rounded-md border border-line-strong bg-surface-sunken px-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none sm:text-[15px]"
    />
  )
}

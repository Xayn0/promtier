import type { HTMLAttributes } from 'react'

export default function Card({ className = '', ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={`rounded-lg border border-line bg-surface p-4 sm:p-6 ${className}`} {...props} />
}

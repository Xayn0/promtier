import { useId, type ComponentProps, type ReactNode } from 'react'

// A one-line text field with a label, hint and error: the single-line sibling of Textarea.tsx.
interface InputProps extends ComponentProps<'input'> {
  label: string
  hint?: ReactNode
  error?: string | null
}

export default function Input({ label, hint, error, className = '', ...props }: InputProps) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
      </label>
      <input
        id={id}
        type="text"
        aria-describedby={hint || error ? hintId : undefined}
        aria-invalid={error ? true : undefined}
        className={`min-h-control w-full rounded-md border bg-surface-sunken px-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none sm:text-[15px] ${
          error ? 'border-danger' : 'border-line-strong'
        } ${className}`}
        {...props}
      />
      {(hint || error) && (
        <div id={hintId} className={`text-xs ${error ? 'text-danger' : 'text-fg-subtle'}`}>
          {error || hint}
        </div>
      )}
    </div>
  )
}

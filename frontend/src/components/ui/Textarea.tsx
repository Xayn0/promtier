import { useId, type ComponentProps, type ReactNode } from 'react'

// ComponentProps<'textarea'> is every prop a <textarea> takes, including `ref` (in React 19 a
// ref is a normal prop), so a parent can pass a ref straight through to the real element.
interface TextareaProps extends ComponentProps<'textarea'> {
  label: string
  hint?: ReactNode
  error?: string | null
}

export default function Textarea({ label, hint, error, className = '', ...props }: TextareaProps) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
      </label>
      <textarea
        id={id}
        aria-describedby={hint || error ? hintId : undefined}
        aria-invalid={error ? true : undefined}
        className={`min-h-40 w-full resize-y rounded-md border bg-surface-sunken px-3 py-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none sm:text-[15px] ${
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

import { useEffect, useRef, useState } from 'react'
import type { GenerateRequest } from '../types.ts'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface TextModeProps {
  onSubmit: (request: GenerateRequest) => void
  loading: boolean
  error: string | null
  // Starting text, e.g. from an example card. App remounts this form (a new `key`) to apply it.
  initialText?: string
}

const MAX_LENGTH = 4000

export default function TextMode({ onSubmit, loading, error, initialText = '' }: TextModeProps) {
  const [text, setText] = useState(initialText)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const empty = text.trim().length === 0

  // Prefilled from an example: put the cursor at the end so the user can edit right away.
  // preventScroll leaves the smooth scroll that App starts alone.
  useEffect(() => {
    const el = textareaRef.current
    if (!initialText || !el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [initialText])

  function submit() {
    if (!empty && !loading) onSubmit({ mode: 'text', text: text.trim() })
  }

  return (
    <Card>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Textarea
          ref={textareaRef}
          label="Describe what you want the AI to do"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              submit()
            }
          }}
          maxLength={MAX_LENGTH}
          rows={8}
          placeholder="e.g. Write a friendly email to my landlord asking to fix the heating before winter."
          error={error}
          hint="Include the goal, who it's for, and what a good answer looks like."
        />

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-fg-subtle" aria-live="polite">
            {text.length} / {MAX_LENGTH} characters
          </span>
          <Button type="submit" disabled={empty} loading={loading} className="w-full sm:w-auto">
            {loading ? 'Generating…' : 'Generate prompt'}
          </Button>
        </div>
      </form>
    </Card>
  )
}

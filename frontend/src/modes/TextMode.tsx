import { useState } from 'react'
import type { GeneratePromptRequest } from '../types.ts'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface TextModeProps {
  onSubmit: (request: GeneratePromptRequest) => void
  loading: boolean
  error: string | null
}

const MAX_LENGTH = 4000

export default function TextMode({ onSubmit, loading, error }: TextModeProps) {
  const [text, setText] = useState('')
  const empty = text.trim().length === 0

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

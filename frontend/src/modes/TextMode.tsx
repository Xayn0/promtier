import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { GenerateRequest } from '../types.ts'
import { TEXT_CHIPS } from '../content/examples.ts'
import { useDraft } from '../hooks/useDraft.ts'
import { modKeyLabel } from '../lib/text.ts'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface TextModeProps {
  onSubmit: (request: GenerateRequest) => void
  loading: boolean
  error: string | null
  // Starting text, e.g. from an example card. App remounts this form (a new `key`) to apply it.
  // Without it, the saved draft is restored (see hooks/useDraft.ts).
  initialText?: string
}

const MAX_LENGTH = 4000
const MOD_KEY = modKeyLabel()

export default function TextMode({ onSubmit, loading, error, initialText = '' }: TextModeProps) {
  const [text, setText] = useDraft(initialText)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  // Derived state: `empty` is computed from `text` on every render instead of being stored in
  // its own useState. Storing it separately could let the two get out of sync.
  const empty = text.trim().length === 0

  // Prefilled from an example: put the cursor at the end so the user can edit right away.
  // preventScroll leaves the smooth scroll that App starts alone.
  useEffect(() => {
    if (initialText) focusAtEnd(textareaRef.current, { preventScroll: true })
  }, [initialText])

  function submit() {
    if (!empty && !loading) onSubmit({ mode: 'text', text: text.trim() })
  }

  // Keyboard events: onKeyDown runs on every key press in the textarea. `e.key` is the key's
  // name; ctrlKey/metaKey say whether Ctrl or ⌘ (Meta) was held. Plain Enter still makes a new
  // line; only Ctrl+Enter / ⌘+Enter submits. isComposing is true while an input method (e.g.
  // for Chinese or Japanese) is still building a character; Enter then belongs to it, not to us.
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  function fill(chipText: string) {
    setText(chipText)
    // Wait one frame so the new text is in the box before moving the cursor to its end.
    requestAnimationFrame(() => focusAtEnd(textareaRef.current))
  }

  function clear() {
    setText('')
    textareaRef.current?.focus()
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
          onKeyDown={onKeyDown}
          maxLength={MAX_LENGTH}
          rows={8}
          placeholder="e.g. Write a friendly email to my landlord asking to fix the heating before winter."
          error={error}
          hint="Include the goal, who it's for, and what a good answer looks like."
        />

        {/* Quick-fill chips, from content/examples.ts. Only shown while the box is empty, so a
            click never throws away something the user wrote. */}
        {empty && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-fg-subtle">Try:</span>
            {TEXT_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => fill(chip.prefill)}
                className="min-h-control rounded-full border border-line-strong px-4 text-sm text-fg-muted transition-colors hover:border-accent hover:text-fg"
              >
                {chip.chip}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1">
            <span className="text-xs text-fg-subtle" aria-live="polite">
              {text.length} / {MAX_LENGTH} characters
            </span>
            {!empty && (
              <button
                type="button"
                onClick={clear}
                disabled={loading}
                className="min-h-control rounded-sm px-3 text-xs text-fg-muted hover:bg-surface-raised hover:text-fg disabled:opacity-50"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex w-full items-center gap-3 sm:w-auto">
            {/* Only for devices with a mouse/trackpad: touch-only screens have no Ctrl or ⌘ key.
                any-pointer-fine matches when any fine pointer (mouse, trackpad, pen) exists. */}
            <span className="hidden text-xs text-fg-subtle any-pointer-fine:inline">
              <kbd className="rounded-sm border border-line-strong px-1.5 py-0.5 font-sans">{MOD_KEY}</kbd>
              {' + '}
              <kbd className="rounded-sm border border-line-strong px-1.5 py-0.5 font-sans">Enter</kbd>
            </span>
            <Button type="submit" disabled={empty} loading={loading} className="w-full sm:w-auto">
              {loading ? 'Generating…' : 'Generate prompt'}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  )
}

function focusAtEnd(el: HTMLTextAreaElement | null, options?: FocusOptions) {
  if (!el) return
  el.focus(options)
  el.setSelectionRange(el.value.length, el.value.length)
}

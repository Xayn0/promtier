import type { KeyboardEvent } from 'react'
import { TEXT_MAX } from '../../types.ts'
import { ENGLISH, type LanguageOption } from '../../content/languages.ts'
import type { useNativeFlow, NativeStep } from '../../hooks/useNativeFlow.ts'
import { isSubmitShortcut } from '../../lib/keyboard.ts'
import ShortcutHint from '../ShortcutHint.tsx'
import Button from '../ui/Button.tsx'
import Skeleton from '../ui/Skeleton.tsx'
import Textarea from '../ui/Textarea.tsx'

type AvailableLanguage = Extract<LanguageOption, { available: true }>

interface TranslateStepProps {
  flow: ReturnType<typeof useNativeFlow>
  language: AvailableLanguage
  original: string
  onOriginalChange: (text: string) => void
  // The first box's label and hint (the language data has a default label).
  originalLabel?: string
  originalHint: string
  // What the confirm button says, and the hint under the English box.
  confirmLabel: string // e.g. "Generate prompt" or "Continue"
  confirmAgainLabel?: string // after it was used once, e.g. "Generate again"
  confirmingLabel: string // while it runs, e.g. "Generating…"
  reviewHint: string
  error?: string | null // an error from the confirm step (shown on the English box)
  loading?: boolean
}

// The shared translate step: write in your language → "Translate to English" → check and edit
// the English → confirm. The state machine is hooks/useNativeFlow.ts; "Your language" and Hybrid
// (in German) both draw it with this component, each with its own button labels.
export default function TranslateStep({
  flow,
  language,
  original,
  onOriginalChange,
  originalLabel = language.inputLabel,
  originalHint,
  confirmLabel,
  confirmAgainLabel = confirmLabel,
  confirmingLabel,
  reviewHint,
  error = null,
  loading = false,
}: TranslateStepProps) {
  const { step, english } = flow.state
  const onInputStep = step === 'input' || step === 'translating'

  function onOriginalKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isSubmitShortcut(e)) {
      e.preventDefault()
      flow.translate(original)
    }
  }

  function onEnglishKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isSubmitShortcut(e)) {
      e.preventDefault()
      flow.confirm()
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Steps step={step} languageName={language.name} />

      {onInputStep ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            flow.translate(original)
          }}
        >
          <Textarea
            label={originalLabel}
            value={original}
            onChange={(e) => onOriginalChange(e.target.value)}
            onKeyDown={onOriginalKeyDown}
            lang={language.code}
            dir={language.dir}
            spellCheck
            maxLength={TEXT_MAX}
            rows={7}
            placeholder={language.placeholder}
            error={flow.state.error}
            hint={originalHint}
          />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-subtle" aria-live="polite">
              {original.length} / {TEXT_MAX} characters
            </span>
            <div className="flex w-full items-center gap-3 sm:w-auto">
              <ShortcutHint />
              <Button
                type="submit"
                disabled={!original.trim()}
                loading={step === 'translating'}
                className="w-full sm:w-auto"
              >
                {step === 'translating' ? 'Translating…' : 'Translate to English'}
              </Button>
            </div>
          </div>
          {/* Loading state: where the English version is about to appear. */}
          {step === 'translating' && (
            <div className="flex flex-col gap-2" aria-hidden="true">
              <Skeleton className="w-5/12" />
              <Skeleton className="h-24 rounded-md" />
            </div>
          )}
        </form>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            flow.confirm()
          }}
        >
          <Textarea
            label="English version, edit if anything's off"
            value={english}
            onChange={(e) => flow.editEnglish(e.target.value)}
            onKeyDown={onEnglishKeyDown}
            lang={ENGLISH.lang}
            dir={ENGLISH.dir}
            spellCheck
            maxLength={TEXT_MAX}
            rows={7}
            error={error}
            hint={reviewHint}
          />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={flow.back} disabled={step === 'generating'} className="w-full sm:w-auto">
              ← Back to {language.name}
            </Button>
            <div className="flex w-full items-center gap-3 sm:w-auto">
              <ShortcutHint />
              <Button
                type="submit"
                disabled={!english.trim()}
                loading={step === 'generating' || loading}
                className="w-full sm:w-auto"
              >
                {step === 'generating' ? confirmingLabel : step === 'done' ? confirmAgainLabel : confirmLabel}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}

// "1 Write in German · 2 Check the English": aria-current="step" marks the current step for
// screen readers, the same way the colours do for sighted users.
function Steps({ step, languageName }: { step: NativeStep; languageName: string }) {
  const second = step !== 'input' && step !== 'translating'
  const items = [`Write in ${languageName}`, 'Check the English']
  return (
    <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {items.map((label, i) => {
        const current = (i === 1) === second
        return (
          <li
            key={label}
            aria-current={current ? 'step' : undefined}
            className={`flex items-center gap-2 ${current ? 'text-fg' : 'text-fg-subtle'}`}
          >
            <span
              aria-hidden="true"
              className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold ${
                current ? 'bg-accent text-on-accent' : 'bg-surface-raised text-fg-muted'
              }`}
            >
              {i + 1}
            </span>
            {label}
          </li>
        )
      })}
    </ol>
  )
}

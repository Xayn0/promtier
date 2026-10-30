import { useState, type KeyboardEvent } from 'react'
import type { GenerateRequest, Language } from '../types.ts'
import { DEFAULT_LANGUAGE, ENGLISH, LANGUAGES, languageByCode } from '../content/languages.ts'
import { nativeDraftKey, useDraft } from '../hooks/useDraft.ts'
import { useNativeFlow, type NativeStep } from '../hooks/useNativeFlow.ts'
import { isSubmitShortcut } from '../lib/keyboard.ts'
import { useToast } from '../components/toast/useToast.ts'
import ShortcutHint from '../components/ShortcutHint.tsx'
import Badge from '../components/ui/Badge.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface NativeLanguageModeProps {
  // App's submit handler; resolves to true once the prompt is on screen.
  onSubmit: (request: GenerateRequest) => Promise<boolean>
  loading: boolean
  error: string | null // a /generate error, from App
  // Starting text from the example card; otherwise the saved draft for this language.
  initialText?: string
}

const MAX_LENGTH = 4000

// The plan's Phase 4: write in your language -> /translate -> check and edit the English ->
// /generate. The steps are a state machine in hooks/useNativeFlow.ts; this file only draws it.
export default function NativeLanguageMode({ onSubmit, loading, error, initialText = '' }: NativeLanguageModeProps) {
  const toast = useToast()
  // Only German can be picked today, so the draft key never changes while this is mounted.
  const [code] = useState<Language>(DEFAULT_LANGUAGE)
  const language = languageByCode(code)
  const [original, setOriginal] = useDraft(nativeDraftKey(code), initialText)
  const flow = useNativeFlow(code, onSubmit, toast.error)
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
      flow.generate()
    }
  }

  return (
    <Card className="flex flex-col gap-5">
      {/* A fieldset groups related controls; its legend is read out as the group's name. */}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium text-fg">Your language</legend>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((option) => (
            <label
              key={option.code}
              className={`flex min-h-control items-center gap-2 rounded-option border px-4 text-sm ${
                !option.available
                  ? 'cursor-not-allowed border-line text-fg-subtle'
                  : option.code === code
                    ? 'border-accent bg-selected text-fg'
                    : 'cursor-pointer border-line-strong text-fg-muted hover:text-fg'
              }`}
            >
              <input
                type="radio"
                name="native-language"
                value={option.code}
                checked={option.code === code}
                disabled={!option.available}
                readOnly
                className="accent-accent"
              />
              <span>
                {option.name}{' '}
                <span lang={option.code} dir={option.dir} className="text-fg-subtle">
                  ({option.nativeName})
                </span>
              </span>
              {!option.available && <Badge>Coming soon</Badge>}
            </label>
          ))}
        </div>
      </fieldset>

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
            label={language.inputLabel}
            value={original}
            onChange={(e) => setOriginal(e.target.value)}
            onKeyDown={onOriginalKeyDown}
            lang={language.code}
            dir={language.dir}
            spellCheck
            maxLength={MAX_LENGTH}
            rows={7}
            placeholder={language.placeholder}
            error={flow.state.error}
            hint={`Write the way you'd say it. Promtier translates it to English first, and you can check the result.`}
          />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-subtle" aria-live="polite">
              {original.length} / {MAX_LENGTH} characters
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
        </form>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            flow.generate()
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
            maxLength={MAX_LENGTH}
            rows={7}
            error={error}
            hint={`Promtier writes the prompt from this English text and notes that you wrote it in ${language.name}.`}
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
                {step === 'generating' ? 'Generating…' : step === 'done' ? 'Generate again' : 'Generate prompt'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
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

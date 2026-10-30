import { useState, type KeyboardEvent } from 'react'
import type { GenerateRequest, Language } from '../types.ts'
import { DEFAULT_LANGUAGE, ENGLISH_OPTION, LANGUAGES, languageByCode } from '../content/languages.ts'
import { hybridDraftKey, useDraft } from '../hooks/useDraft.ts'
import { useInterview } from '../hooks/useInterview.ts'
import { useNativeFlow } from '../hooks/useNativeFlow.ts'
import { isSubmitShortcut } from '../lib/keyboard.ts'
import { useToast } from '../components/toast/useToast.ts'
import InterviewPanel from '../components/interview/InterviewPanel.tsx'
import LanguagePicker from '../components/translate/LanguagePicker.tsx'
import TranslateStep from '../components/translate/TranslateStep.tsx'
import ShortcutHint from '../components/ShortcutHint.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Textarea from '../components/ui/Textarea.tsx'

interface HybridModeProps {
  // App's submit handler; resolves to true once the prompt is on screen.
  onSubmit: (request: GenerateRequest) => Promise<boolean>
  error: string | null // a /generate error, from App
  // Starting text from the example card; otherwise the saved draft.
  initialText?: string
}

type WrittenIn = 'en' | Language
const MAX_LENGTH = 4000
const LABEL = "Describe what you need; we'll ask about anything missing"

// The plan's Phase 6: one text box, then only the follow-up questions it needs. The user's
// description becomes the context for the SAME interview as Multiple choice (useInterview with a
// hybrid config), so the AI asks only about gaps: maybe several questions, maybe none. Written in
// German, it goes through the shared translate step first (the same one as "Your language").
export default function HybridMode({ onSubmit, error, initialText = '' }: HybridModeProps) {
  const toast = useToast()
  const [writtenIn, setWrittenIn] = useState<WrittenIn>('en')
  const [text, setText] = useDraft(hybridDraftKey(writtenIn), initialText)
  // The English description the interview is running on, and the language it came from.
  const [context, setContext] = useState<{ text: string; language?: Language } | null>(null)

  const interview = useInterview(
    { mode: 'hybrid', contextText: context?.text ?? '', language: context?.language },
    onSubmit,
  )
  const german = languageByCode(DEFAULT_LANGUAGE)
  const flow = useNativeFlow(
    german.code,
    async (english) => {
      begin(english, german.code)
      return true
    },
    toast.error,
  )

  function begin(english: string, language?: Language) {
    setContext({ text: english.trim(), language })
    interview.start()
  }

  // Back to the text. Its answers are cleared: with a different description the gaps change.
  function edit() {
    interview.editGoal()
    setContext(null)
  }

  function continueInEnglish() {
    if (text.trim()) begin(text)
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isSubmitShortcut(e)) {
      e.preventDefault()
      continueInEnglish()
    }
  }

  if (context) {
    const busy = interview.state.status === 'generating' || interview.state.status === 'done'
    return (
      <Card className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface-sunken px-3 py-1">
          {/* <details> is the browser's own collapsible: clicking the summary shows or hides the rest. */}
          <details className="group min-w-0 flex-1">
            <summary className="flex min-h-control cursor-pointer list-none items-center gap-2 text-sm text-fg">
              <span aria-hidden="true" className="text-fg-subtle transition-transform group-open:rotate-90">
                ›
              </span>
              Your description
              {context.language && <span className="text-fg-subtle">(translated from German)</span>}
            </summary>
            <p className="pb-3 text-sm whitespace-pre-wrap text-fg-muted">{context.text}</p>
          </details>
          <button
            type="button"
            onClick={edit}
            disabled={busy}
            className="min-h-control shrink-0 rounded-sm px-3 text-sm text-fg-muted hover:bg-surface-raised hover:text-fg disabled:opacity-50"
          >
            Edit
          </button>
        </div>

        <InterviewPanel
          interview={interview}
          error={error}
          restartLabel="Edit description"
          onRestart={edit}
          noQuestionsNote="Your description covered everything, so there were no questions."
        />
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-5">
      <LanguagePicker
        legend="Written in"
        name="hybrid-language"
        options={[ENGLISH_OPTION, ...LANGUAGES]}
        value={writtenIn}
        onChange={(code) => setWrittenIn(code as WrittenIn)}
      />

      {writtenIn === 'en' ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            continueInEnglish()
          }}
        >
          <Textarea
            label={LABEL}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            lang="en"
            dir="ltr"
            maxLength={MAX_LENGTH}
            rows={7}
            placeholder="e.g. A short talk for my team about our new project. I have rough notes."
            hint="Write as much or as little as you like. The more you say, the fewer questions."
          />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-subtle" aria-live="polite">
              {text.length} / {MAX_LENGTH} characters
            </span>
            <div className="flex w-full items-center gap-3 sm:w-auto">
              <ShortcutHint />
              <Button type="submit" disabled={!text.trim()} className="w-full sm:w-auto">
                Continue
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <TranslateStep
          flow={flow}
          language={german}
          original={text}
          onOriginalChange={setText}
          originalLabel={`${LABEL} (in ${german.name})`}
          originalHint="Promtier translates it to English first, and you can check the result."
          confirmLabel="Continue"
          confirmingLabel="Starting…"
          reviewHint="Promtier asks about anything this leaves out, then writes the prompt."
        />
      )}
    </Card>
  )
}

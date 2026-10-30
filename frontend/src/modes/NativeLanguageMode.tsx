import { useState } from 'react'
import type { GenerateRequest, Language } from '../types.ts'
import { DEFAULT_LANGUAGE, LANGUAGES, languageByCode } from '../content/languages.ts'
import { nativeDraftKey, useDraft } from '../hooks/useDraft.ts'
import { useNativeFlow } from '../hooks/useNativeFlow.ts'
import { useToast } from '../components/toast/useToast.ts'
import LanguagePicker from '../components/translate/LanguagePicker.tsx'
import TranslateStep from '../components/translate/TranslateStep.tsx'
import Card from '../components/ui/Card.tsx'

interface NativeLanguageModeProps {
  // App's submit handler; resolves to true once the prompt is on screen.
  onSubmit: (request: GenerateRequest) => Promise<boolean>
  loading: boolean
  error: string | null // a /generate error, from App
  // Starting text from the example card; otherwise the saved draft for this language.
  initialText?: string
}

// The plan's Phase 4: write in your language -> /translate -> check and edit the English ->
// /generate. The translate step is shared with Hybrid (components/translate/TranslateStep.tsx and
// hooks/useNativeFlow.ts); this mode only adds the language choice and what "confirm" does.
export default function NativeLanguageMode({ onSubmit, loading, error, initialText = '' }: NativeLanguageModeProps) {
  const toast = useToast()
  // Only German can be picked today (Arabic is listed but disabled).
  const [code, setCode] = useState<Language>(DEFAULT_LANGUAGE)
  const language = languageByCode(code)
  const [original, setOriginal] = useDraft(nativeDraftKey(code), initialText)
  const flow = useNativeFlow(
    code,
    (english) => onSubmit({ mode: 'native', text: english, language: code }),
    toast.error,
  )

  return (
    <Card className="flex flex-col gap-5">
      <LanguagePicker
        legend="Your language"
        name="native-language"
        options={LANGUAGES}
        value={code}
        onChange={(next) => setCode(next as Language)}
      />
      <TranslateStep
        flow={flow}
        language={language}
        original={original}
        onOriginalChange={setOriginal}
        originalHint="Write the way you'd say it. Promtier translates it to English first, and you can check the result."
        confirmLabel="Generate prompt"
        confirmAgainLabel="Generate again"
        confirmingLabel="Generating…"
        reviewHint={`Promtier writes the prompt from this English text and notes that you wrote it in ${language.name}.`}
        error={error}
        loading={loading}
      />
    </Card>
  )
}

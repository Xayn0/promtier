import ComingSoon from '../components/ComingSoon.tsx'

// TODO (Step 3):
// - Language picker: German ('de') first; Arabic ('ar', right-to-left input) later.
// - Textarea for the user's description in that language.
// - Optionally show the English translation (translate()) so the user can check it.
// - On submit, call onSubmit({ mode: 'native', text, language }).
export default function NativeLanguageMode() {
  return (
    <ComingSoon
      title="Deutsch"
      description="Describe what you want in German; Promtier translates it to English first, because language models work best in English."
    />
  )
}

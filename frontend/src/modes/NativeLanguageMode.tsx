import type { GeneratePromptRequest } from '../types.ts'

interface NativeLanguageModeProps {
  onSubmit: (request: GeneratePromptRequest) => void
}

// TODO (Step 3):
// - Language picker: German ('de') first; Arabic ('ar', right-to-left input) later.
// - Textarea for the user's description in that language.
// - Optionally show the English translation (translate()) so the user can check it.
// - On submit, call onSubmit({ mode: 'native', text, language }).
export default function NativeLanguageMode(_props: NativeLanguageModeProps) {
  return <div>Native language mode placeholder</div>
}

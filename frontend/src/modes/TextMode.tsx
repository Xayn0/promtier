import type { GeneratePromptRequest } from '../types.ts'

interface TextModeProps {
  onSubmit: (request: GeneratePromptRequest) => void
}

// TODO (Step 3): a textarea where the user describes what they want in English;
// on submit, call onSubmit({ mode: 'text', text }).
export default function TextMode(_props: TextModeProps) {
  return <div>Text mode placeholder</div>
}

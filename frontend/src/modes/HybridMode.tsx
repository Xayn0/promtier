import type { GeneratePromptRequest } from '../types.ts'

interface HybridModeProps {
  onSubmit: (request: GeneratePromptRequest) => void
}

// TODO (Step 3): combine the other modes in one form: MCQ answers plus free text
// in English or the native language. On submit, call
// onSubmit({ mode: 'hybrid', answers, text, language }).
export default function HybridMode(_props: HybridModeProps) {
  return <div>Hybrid mode placeholder</div>
}

import type { GeneratePromptRequest } from '../types.ts'

interface McqModeProps {
  onSubmit: (request: GeneratePromptRequest) => void
}

// TODO (Step 3):
// - Ask for a one-line goal, then fetch tailored questions with getQuestions().
// - Render each question's options (plus an "other" free-text field).
// - On submit, call onSubmit({ mode: 'mcq', answers }).
export default function McqMode(_props: McqModeProps) {
  return <div>MCQ mode placeholder</div>
}

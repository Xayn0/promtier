import ComingSoon from '../components/ComingSoon.tsx'

// TODO (Step 3):
// - Ask for a one-line goal, then fetch tailored questions with getQuestions().
// - Render each question's options (plus an "other" free-text field).
// - On submit, call onSubmit({ mode: 'mcq', answers }).
export default function McqMode() {
  return (
    <ComingSoon
      title="Multiple choice"
      description="Answer a few quick questions about your goal, audience, tone and format, and Promtier builds the prompt from your answers."
    />
  )
}

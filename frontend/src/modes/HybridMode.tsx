import ComingSoon from '../components/ComingSoon.tsx'

// TODO (Step 3): combine the other modes in one form: MCQ answers plus free text
// in English or the native language. On submit, call
// onSubmit({ mode: 'hybrid', answers, text, language }).
export default function HybridMode() {
  return (
    <ComingSoon
      title="Hybrid"
      description="Mix multiple-choice answers with your own notes, in English or German, in one go."
    />
  )
}

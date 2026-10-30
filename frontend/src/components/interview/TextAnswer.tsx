import type { Answer, Question } from '../../types.ts'

interface TextAnswerProps {
  question: Question
  answer: Answer
  onChange: (answer: Answer) => void
}

// A free-text answer. Ctrl/⌘+Enter goes to the next question (handled by QuestionCard);
// plain Enter makes a new line.
export default function TextAnswer({ question, answer, onChange }: TextAnswerProps) {
  return (
    <textarea
      aria-label={question.text}
      value={answer.text ?? ''}
      onChange={(e) => onChange({ optionIds: [], text: e.target.value })}
      rows={3}
      maxLength={1000}
      placeholder="Type your answer"
      className="w-full resize-y rounded-md border border-line-strong bg-surface-sunken px-3 py-3 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none sm:text-[15px]"
    />
  )
}

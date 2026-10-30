import type { Answer, Question } from '../../types.ts'
import { optionsOf } from './answers.ts'
import OptionButton from './OptionButton.tsx'

interface YesNoAnswerProps {
  question: Question
  answer: Answer
  onChange: (answer: Answer) => void
}

// Yes/no questions have no options from the AI; the answer is optionIds ['yes'] or ['no'].
export default function YesNoAnswer({ question, answer, onChange }: YesNoAnswerProps) {
  return (
    <div role="radiogroup" aria-label={question.text} className="grid grid-cols-2 gap-2">
      {optionsOf(question).map((choice, i) => (
        <OptionButton
          key={choice.id}
          role="radio"
          selected={answer.optionIds[0] === choice.id}
          onClick={() => onChange({ optionIds: [choice.id] })}
          shortcut={i + 1}
        >
          {choice.label}
        </OptionButton>
      ))}
    </div>
  )
}

import type { Answer, Question } from '../../types.ts'
import { pickOption } from './answers.ts'
import OptionButton from './OptionButton.tsx'
import OtherField from './OtherField.tsx'

interface ChoiceAnswerProps {
  question: Question // type 'single' or 'multi'
  answer: Answer
  onChange: (answer: Answer) => void
}

export const OTHER_LABEL = 'Something else…'

// single and multi choice share this: the only difference is whether picking an option replaces
// the selection (single, like radio buttons) or toggles it (multi, like checkboxes).
// The grid has one column on narrow phones and two from 480px. It works for any number of
// options the AI sends (0-8); with none, only "Something else…" (if allowed) is shown.
export default function ChoiceAnswer({ question, answer, onChange }: ChoiceAnswerProps) {
  const multi = question.type === 'multi'
  const otherOn = answer.otherText !== undefined && answer.otherText !== null

  function toggleOther() {
    if (multi) onChange({ ...answer, otherText: otherOn ? undefined : '' })
    else onChange({ optionIds: [], otherText: otherOn ? undefined : (answer.otherText ?? '') })
  }

  return (
    <div className="flex flex-col gap-3">
      {multi && <p className="text-xs text-fg-subtle">Pick any that apply.</p>}
      {/* role="radiogroup" / "group" tells screen readers these buttons belong together. */}
      <div
        role={multi ? 'group' : 'radiogroup'}
        aria-label={question.text}
        className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2"
      >
        {question.options.map((option, i) => (
          <OptionButton
            key={option.id}
            role={multi ? 'checkbox' : 'radio'}
            selected={answer.optionIds.includes(option.id)}
            onClick={() => onChange(pickOption(question, answer, option.id))}
            shortcut={i < 8 ? i + 1 : undefined}
          >
            {option.label}
          </OptionButton>
        ))}
        {question.allowOther && (
          <OptionButton role={multi ? 'checkbox' : 'radio'} selected={otherOn} onClick={toggleOther}>
            {OTHER_LABEL}
          </OptionButton>
        )}
      </div>
      {otherOn && (
        <OtherField value={answer.otherText ?? ''} onChange={(otherText) => onChange({ ...answer, otherText })} />
      )}
    </div>
  )
}

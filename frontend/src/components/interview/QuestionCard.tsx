import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { Answer, Question } from '../../types.ts'
import { isSubmitShortcut } from '../../lib/keyboard.ts'
import { optionsOf, pickOption } from './answers.ts'
import ChoiceAnswer from './ChoiceAnswer.tsx'
import TextAnswer from './TextAnswer.tsx'
import YesNoAnswer from './YesNoAnswer.tsx'

interface QuestionCardProps {
  number: number // "Question N": counted up as we go, never "N of M" (the AI decides the length)
  question: Question
  answer: Answer
  onChange: (answer: Answer) => void
  onNext: () => void
  footer: ReactNode // the Back / Skip / Next buttons, from McqMode
}

// Renders one question from the AI, whatever its type. `question.type` decides which answer
// component is drawn; the switch below is the only place that knows the types, so adding one
// means writing its component and adding a case here (and to the Question type in types.ts).
function AnswerInput({ question, answer, onChange }: Pick<QuestionCardProps, 'question' | 'answer' | 'onChange'>) {
  switch (question.type) {
    case 'single':
    case 'multi':
      return <ChoiceAnswer question={question} answer={answer} onChange={onChange} />
    case 'yesno':
      return <YesNoAnswer question={question} answer={answer} onChange={onChange} />
    case 'text':
      return <TextAnswer question={question} answer={answer} onChange={onChange} />
    default: {
      // If a new type is added to types.ts but not here, TypeScript flags this line: `never`
      // means "this should be impossible", so every type must be handled above.
      const unhandled: never = question.type
      return <p className="text-sm text-danger">Unknown question type: {String(unhandled)}</p>
    }
  }
}

export default function QuestionCard({ number, question, answer, onChange, onNext, footer }: QuestionCardProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Focus management: when a new question appears, move keyboard focus to its heading, so
  // keyboard and screen-reader users start at the question instead of wherever they were.
  // tabIndex={-1} lets the heading take focus from code without becoming a Tab stop.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [question.id])

  // Keyboard shortcuts while focus is inside the card:
  // - 1-8 pick an option (single, multi, yes/no), unless the user is typing in a text field;
  // - Enter goes to Next, except on a button (where Enter presses that button) or in a text box;
  // - Ctrl/⌘+Enter goes to Next from inside a text box too.
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    const typing = !!target.closest('input, textarea')
    if (typing) {
      if (isSubmitShortcut(e)) {
        e.preventDefault()
        onNext()
      }
      return
    }
    if (/^[1-8]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && question.type !== 'text') {
      const option = optionsOf(question)[Number(e.key) - 1]
      if (option) {
        e.preventDefault()
        onChange(pickOption(question, answer, option.id))
      }
      return
    }
    if (e.key === 'Enter' && !target.closest('button')) {
      e.preventDefault()
      onNext()
    }
  }

  return (
    <div onKeyDown={onKeyDown} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium tracking-[0.06em] text-accent uppercase">Question {number}</p>
        <h3 ref={headingRef} tabIndex={-1} className="text-[21px] leading-7 focus-visible:outline-none">
          {question.text}
        </h3>
      </div>
      <AnswerInput question={question} answer={answer} onChange={onChange} />
      {footer}
    </div>
  )
}

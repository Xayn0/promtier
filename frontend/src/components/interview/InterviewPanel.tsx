import { useState } from 'react'
import type { Answer, Question } from '../../types.ts'
import type { useInterview } from '../../hooks/useInterview.ts'
import { EMPTY_ANSWER, isAnswered } from './answers.ts'
import AnsweredTrail from './AnsweredTrail.tsx'
import QuestionCard from './QuestionCard.tsx'
import Button from '../ui/Button.tsx'
import Skeleton from '../ui/Skeleton.tsx'

interface InterviewPanelProps {
  // Everything useInterview returns. ReturnType<typeof useInterview> is "whatever that function
  // returns", so this stays in sync with the hook without a hand-written copy of its shape.
  interview: ReturnType<typeof useInterview>
  error: string | null // a /generate error, from App
  // The button shown with the result for starting again ("New goal", "Edit description").
  restartLabel: string
  onRestart: () => void
  // Shown when the AI needed no questions at all (Hybrid, when the description covered everything).
  noQuestionsNote?: string
}

// The interview itself, shared by Multiple choice (Phase 5) and Hybrid (Phase 6): the answered
// trail, the current question, loading, writing the prompt, the result and errors. Each mode
// wraps it in its own Card with its own header (the goal, or the description).
export default function InterviewPanel({
  interview,
  error,
  restartLabel,
  onRestart,
  noQuestionsNote,
}: InterviewPanelProps) {
  const { status, history, cursor } = interview.state
  const busy = status === 'generating' || status === 'done'
  const noQuestions = history.length === 0 && (busy || status === 'result')

  return (
    <>
      <AnsweredTrail
        history={history}
        current={status === 'asking' ? cursor : -1}
        onJump={interview.jump}
        disabled={busy}
      />

      {/* A live region: screen readers announce its text when it changes ("Question 3"). */}
      <p className="sr-only" aria-live="polite">
        {status === 'asking' ? `Question ${cursor + 1}` : status === 'loading' ? 'Loading the next question' : ''}
      </p>

      {noQuestions && noQuestionsNote && (
        <p className="rounded-md border border-line bg-surface-sunken px-3 py-2.5 text-sm text-fg-muted">
          {noQuestionsNote}
        </p>
      )}

      {status === 'asking' && interview.question && (
        // The key remounts the step for every question, so its answer starts fresh (or saved).
        <QuestionStep
          key={`${cursor}-${interview.question.id}`}
          number={cursor + 1}
          question={interview.question}
          saved={interview.savedAnswer}
          canGoBack={cursor > 0}
          canGenerateNow={history.length > 0}
          onAnswer={interview.answer}
          onBack={interview.back}
          onGenerateNow={interview.generateNow}
        />
      )}

      {status === 'loading' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2.5">
            <p className="text-sm text-fg-muted">Thinking of the next question…</p>
            <Skeleton className="h-5 w-8/12" />
            <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-control rounded-option" />
              ))}
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" onClick={interview.back} disabled={cursor === 0}>
              Back
            </Button>
            {history.length > 0 && (
              <Button variant="secondary" onClick={interview.generateNow}>
                Generate now
              </Button>
            )}
          </div>
        </div>
      )}

      {busy && (
        <p className="flex items-center gap-3 text-sm text-fg-muted" role="status">
          <span
            aria-hidden="true"
            className="size-4 animate-spin rounded-full border-2 border-accent border-r-transparent"
          />
          {noQuestions
            ? 'Writing your prompt…'
            : `Writing your prompt from ${history.length} ${history.length === 1 ? 'answer' : 'answers'}…`}
        </p>
      )}

      {status === 'result' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Your prompt is ready.{history.length > 0 && ' Click an answer above to change it.'}
          </p>
          <Button variant="secondary" onClick={onRestart} className="w-full sm:w-auto sm:self-start">
            {restartLabel}
          </Button>
        </div>
      )}

      {status === 'error' && (
        <div className="flex flex-col gap-3" role="alert">
          <p className="text-sm text-danger">
            {interview.state.retry === 'generate' ? (error ?? interview.state.error) : interview.state.error}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" onClick={interview.back} disabled={cursor === 0}>
              Back
            </Button>
            <Button onClick={interview.retry}>Try again</Button>
          </div>
        </div>
      )}
    </>
  )
}

interface QuestionStepProps {
  number: number
  question: Question
  saved?: Answer
  canGoBack: boolean
  canGenerateNow: boolean
  onAnswer: (answer: Answer) => void
  onBack: () => void
  onGenerateNow: () => void
}

// One question plus its buttons. The answer being edited lives here until Next or Skip.
function QuestionStep({
  number,
  question,
  saved,
  canGoBack,
  canGenerateNow,
  onAnswer,
  onBack,
  onGenerateNow,
}: QuestionStepProps) {
  const [answer, setAnswer] = useState<Answer>(saved ?? EMPTY_ANSWER)
  const answered = isAnswered(question, answer)

  function next() {
    if (answered) onAnswer(answer)
  }

  return (
    <QuestionCard
      number={number}
      question={question}
      answer={answer}
      onChange={setAnswer}
      onNext={next}
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-between">
          <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex">
            <Button variant="ghost" onClick={onBack} disabled={!canGoBack}>
              Back
            </Button>
            <Button variant="ghost" onClick={() => onAnswer(EMPTY_ANSWER)}>
              Skip
            </Button>
          </div>
          <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex">
            {canGenerateNow && (
              <Button variant="secondary" onClick={onGenerateNow}>
                Generate now
              </Button>
            )}
            <Button onClick={next} disabled={!answered} className={canGenerateNow ? '' : 'col-span-2'}>
              Next
            </Button>
          </div>
        </div>
      }
    />
  )
}

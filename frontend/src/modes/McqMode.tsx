import { useState } from 'react'
import type { Answer, GenerateRequest, Question } from '../types.ts'
import { MCQ_GOAL_DRAFT_KEY, useDraft } from '../hooks/useDraft.ts'
import { useInterview } from '../hooks/useInterview.ts'
import { isSubmitShortcut } from '../lib/keyboard.ts'
import { EMPTY_ANSWER, isAnswered } from '../components/interview/answers.ts'
import AnsweredTrail from '../components/interview/AnsweredTrail.tsx'
import QuestionCard from '../components/interview/QuestionCard.tsx'
import ShortcutHint from '../components/ShortcutHint.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Input from '../components/ui/Input.tsx'
import Skeleton from '../components/ui/Skeleton.tsx'

interface McqModeProps {
  // App's submit handler; resolves to true once the prompt is on screen.
  onSubmit: (request: GenerateRequest) => Promise<boolean>
  error: string | null // a /generate error, from App
  // Starting goal from the example card; otherwise the saved draft.
  initialText?: string
}

const GOAL_MAX = 500

// Multiple choice: a goal, then an interview where the AI picks each next question (the state
// machine is hooks/useInterview.ts), then the prompt. This file only lays the steps out.
export default function McqMode({ onSubmit, error, initialText = '' }: McqModeProps) {
  const [goalDraft, setGoalDraft] = useDraft(MCQ_GOAL_DRAFT_KEY, initialText)
  const interview = useInterview(onSubmit)
  const { status, goal, history, cursor } = interview.state

  if (status === 'goal') {
    return (
      <Card>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (goalDraft.trim()) interview.start(goalDraft)
          }}
        >
          <Input
            label="What do you want the AI to help with?"
            value={goalDraft}
            onChange={(e) => setGoalDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter already submits a one-line field; Ctrl/⌘+Enter does too, like elsewhere.
              if (isSubmitShortcut(e)) {
                e.preventDefault()
                if (goalDraft.trim()) interview.start(goalDraft)
              }
            }}
            maxLength={GOAL_MAX}
            placeholder="e.g. A cover letter for a summer internship"
            hint="One line is enough. Promtier asks follow-up questions, as many as it needs."
          />
          <div className="flex items-center gap-3 sm:justify-end">
            <ShortcutHint />
            <Button type="submit" disabled={!goalDraft.trim()} className="w-full sm:w-auto">
              Start
            </Button>
          </div>
        </form>
      </Card>
    )
  }

  const busy = status === 'generating' || status === 'done'

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm text-fg-muted">
          <span className="text-fg-subtle">Goal: </span>
          <span className="text-fg">{goal}</span>
        </p>
        <button
          type="button"
          onClick={interview.editGoal}
          disabled={busy}
          className="-my-2 min-h-control shrink-0 rounded-sm px-3 text-sm text-fg-muted hover:bg-surface-raised hover:text-fg disabled:opacity-50"
        >
          Change goal
        </button>
      </div>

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
          Writing your prompt from {history.length} {history.length === 1 ? 'answer' : 'answers'}…
        </p>
      )}

      {status === 'result' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Your prompt is ready. Click an answer above to change it, or start again with a new goal.
          </p>
          <Button variant="secondary" onClick={interview.editGoal} className="w-full sm:w-auto sm:self-start">
            New goal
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
    </Card>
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

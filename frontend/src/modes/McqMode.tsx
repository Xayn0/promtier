import type { GenerateRequest } from '../types.ts'
import { MCQ_GOAL_DRAFT_KEY, useDraft } from '../hooks/useDraft.ts'
import { useInterview } from '../hooks/useInterview.ts'
import { isSubmitShortcut } from '../lib/keyboard.ts'
import InterviewPanel from '../components/interview/InterviewPanel.tsx'
import ShortcutHint from '../components/ShortcutHint.tsx'
import Button from '../components/ui/Button.tsx'
import Card from '../components/ui/Card.tsx'
import Input from '../components/ui/Input.tsx'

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
  const interview = useInterview({ mode: 'mcq' }, onSubmit)
  const { status, goal } = interview.state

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

      <InterviewPanel interview={interview} error={error} restartLabel="New goal" onRestart={interview.editGoal} />
    </Card>
  )
}

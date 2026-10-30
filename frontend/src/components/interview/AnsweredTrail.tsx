import type { QAItem } from '../../types.ts'
import { summarizeAnswer } from './answers.ts'

interface AnsweredTrailProps {
  history: QAItem[]
  current: number // the index on screen (history.length = the newest question)
  onJump: (index: number) => void
  disabled?: boolean
}

// The questions answered so far, as "question → short answer". Clicking one jumps back to it.
// No total or progress bar: the AI decides how many questions there will be.
export default function AnsweredTrail({ history, current, onJump, disabled }: AnsweredTrailProps) {
  if (history.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-sans text-sm font-medium text-fg">Your answers</h3>
        <p className="text-xs text-fg-subtle">Changing an answer clears the later ones.</p>
      </div>
      <ol className="flex flex-col gap-1">
        {history.map((item, i) => (
          <li key={`${i}-${item.question.id}`}>
            <button
              type="button"
              onClick={() => onJump(i)}
              disabled={disabled}
              aria-current={i === current ? 'step' : undefined}
              className={`flex min-h-control w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm transition-colors disabled:opacity-60 ${
                i === current ? 'bg-selected text-fg' : 'text-fg-muted hover:bg-surface-raised hover:text-fg'
              }`}
            >
              <span aria-hidden="true" className="w-5 shrink-0 text-xs text-fg-subtle">
                {i + 1}.
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:gap-2">
                <span className="truncate">{item.question.text}</span>
                <span className="truncate text-fg-subtle">
                  <span aria-hidden="true">→ </span>
                  <span className="sr-only">Your answer: </span>
                  {summarizeAnswer(item.question, item.answer)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

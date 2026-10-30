import { EXAMPLES, EXAMPLES_INTRO, EXAMPLES_TITLE, type Example } from '../content/examples.ts'
import { MODE_LABELS } from '../content/modes.ts'
import Badge from './ui/Badge.tsx'

interface ExamplesProps {
  onPick: (example: Example) => void
}

// The cards come from content/examples.ts. Each card is a <button>, so it works with the
// keyboard too. What a click does (switch mode, prefill, scroll) is up to App via onPick.
export default function Examples({ onPick }: ExamplesProps) {
  return (
    <section id="examples" aria-labelledby="examples-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="examples-title" className="text-[26px] leading-8 sm:text-[30px] sm:leading-9">
          {EXAMPLES_TITLE}
        </h2>
        <p className="text-fg-muted">{EXAMPLES_INTRO}</p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {EXAMPLES.map((example) => (
          <li key={example.id} className="flex">
            <button
              type="button"
              onClick={() => onPick(example)}
              className="flex w-full flex-col items-start gap-2 rounded-lg border border-line bg-surface p-4 text-start transition-colors hover:border-line-strong hover:bg-surface-raised sm:p-5"
            >
              <Badge tone={example.mode === 'text' ? 'accent' : 'neutral'}>{MODE_LABELS[example.mode]}</Badge>
              <span className="font-serif text-[17px] leading-6 font-semibold text-fg">{example.title}</span>
              <span className="text-sm text-fg-muted">{example.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

import { HOW_IT_WORKS_STEPS, HOW_IT_WORKS_TITLE } from '../content/howItWorks.ts'

// The text lives in content/howItWorks.ts; this component only lays it out.
export default function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-it-works-title" className="flex flex-col gap-5">
      <h2 id="how-it-works-title" className="text-[26px] leading-8 sm:text-[30px] sm:leading-9">
        {HOW_IT_WORKS_TITLE}
      </h2>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {HOW_IT_WORKS_STEPS.map((step, i) => (
          <li key={step.title} className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 sm:p-5">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-full bg-selected font-serif text-sm font-semibold text-accent"
            >
              {i + 1}
            </span>
            <h3 className="text-[17px] leading-6">{step.title}</h3>
            <p className="text-sm text-fg-muted">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

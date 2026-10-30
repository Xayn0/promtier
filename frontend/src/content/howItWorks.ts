// The copy for the "How it works" section, kept as data so editing the text never means
// touching a component. HowItWorks.tsx renders these in order, numbered 1-4.

export interface Step {
  title: string
  body: string
}

export const HOW_IT_WORKS_TITLE = 'How it works'

export const HOW_IT_WORKS_STEPS: Step[] = [
  {
    title: 'Pick how you want to explain',
    body: 'Answer multiple-choice questions, write freely in English, write in your own language, or mix all three in Hybrid mode.',
  },
  {
    title: 'Tell Promtier what you need',
    body: 'Describe the goal, who it is for and what a good answer looks like. Rough notes are fine; that is the point.',
  },
  {
    title: 'Get a structured English prompt',
    body: 'Promtier turns your input into a clear prompt with the task, the details, constraints and the output format spelled out.',
  },
  {
    title: 'Copy it into any AI',
    body: 'Paste the prompt into ChatGPT, Claude, Gemini or any other model, and get a better answer on the first try.',
  },
]

// The example cards, kept as data like howItWorks.ts. Clicking a card switches to its mode;
// `prefill` is the text it puts in the input (the goal, for Multiple choice).
// An example with a `chip` label also appears as a quick-fill chip under the Free text box.

import type { Mode } from '../types.ts'

export interface Example {
  id: string
  mode: Mode
  title: string
  description: string
  prefill?: string
  chip?: string
}

export const EXAMPLES_TITLE = 'Examples'
export const EXAMPLES_INTRO = 'Pick one to try it out. You can edit everything before generating.'

export const EXAMPLES: Example[] = [
  {
    id: 'landlord-email',
    mode: 'text',
    title: 'Email to a landlord',
    chip: 'Landlord email',
    description: 'A polite but firm request to fix the heating.',
    prefill:
      'Write a polite but firm email to my landlord asking them to fix the heating before winter. It has been broken for two weeks and I already asked once by phone.',
  },
  {
    id: 'study-plan',
    mode: 'text',
    title: 'Exam study plan',
    chip: 'Study plan',
    description: 'A two-week plan for a linear algebra exam.',
    prefill:
      'Make me a two-week study plan for a first-semester linear algebra exam. I can study about two hours a day and I struggle most with eigenvalues and proofs.',
  },
  {
    id: 'python-script',
    mode: 'text',
    title: 'A small Python script',
    chip: 'Python script',
    description: 'Rename photos by the date they were taken.',
    prefill:
      'Write a Python script that renames all photos in a folder to the date they were taken (from the EXIF data), like 2026-10-30_14-05-12.jpg. Skip files without a date and print what it did.',
  },
  {
    id: 'mcq-cover-letter',
    mode: 'mcq',
    title: 'Cover letter, step by step',
    description: 'Answer a few questions instead of writing it all out.',
    prefill: 'A cover letter for a summer internship at a software company',
  },
  {
    id: 'native-german',
    mode: 'native',
    title: 'Write it in German',
    description: 'Describe a birthday party plan in German.',
    prefill:
      'Hilf mir, eine Überraschungsparty für den 30. Geburtstag meiner Schwester zu planen. Budget etwa 300 Euro.',
  },
  {
    id: 'hybrid-talk',
    mode: 'hybrid',
    title: 'Talk outline',
    description: 'Mix quick answers with your own notes for a 10-minute talk.',
    prefill:
      'A 10-minute talk for my team about our new project. I have rough notes: the goal, the timeline and what we need from them.',
  },
]

// The Free text chips: every text example that has a chip label and some text to fill in.
export const TEXT_CHIPS = EXAMPLES.filter(
  (e): e is Example & { chip: string; prefill: string } => e.mode === 'text' && !!e.chip && !!e.prefill,
)

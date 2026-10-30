// Helpers for the Answer shape (see types.ts) that the interview UI shares.
//
// How each question type fills an Answer:
// - single: optionIds = [the picked id], or [] with otherText when "Something else…" is picked
// - multi:  optionIds = every picked id, plus otherText if "Something else…" is on
// - yesno:  optionIds = ['yes'] or ['no']
// - text:   text = what was typed
// A skipped question is the empty answer: { optionIds: [] } (the backend reads it as "(skipped)").
// `otherText` being a string (even '') means "Something else…" is selected; undefined means not.

import type { Answer, Question } from '../../types.ts'

export const EMPTY_ANSWER: Answer = { optionIds: [] }

export function isAnswered(question: Question, answer: Answer): boolean {
  if (question.type === 'text') return !!answer.text?.trim()
  return answer.optionIds.length > 0 || !!answer.otherText?.trim()
}

// The answer as it's sent: trimmed, with an unused "other" field dropped.
export function cleanAnswer(answer: Answer): Answer {
  const clean: Answer = { optionIds: answer.optionIds }
  if (answer.otherText?.trim()) clean.otherText = answer.otherText.trim()
  if (answer.text?.trim()) clean.text = answer.text.trim()
  return clean
}

export function sameAnswer(a: Answer, b: Answer): boolean {
  const x = cleanAnswer(a)
  const y = cleanAnswer(b)
  return (
    x.optionIds.length === y.optionIds.length &&
    x.optionIds.every((id) => y.optionIds.includes(id)) &&
    x.otherText === y.otherText &&
    x.text === y.text
  )
}

// A short, readable version for the answered trail: "Email", "Tests, Comments", "Skipped".
export function summarizeAnswer(question: Question, answer: Answer): string {
  const labels = new Map(question.options.map((o) => [o.id, o.label]))
  const yesNo: Record<string, string> = { yes: 'Yes', no: 'No' }
  const parts = answer.optionIds.map((id) => labels.get(id) ?? yesNo[id] ?? id)
  if (answer.otherText?.trim()) parts.push(answer.otherText.trim())
  if (answer.text?.trim()) parts.push(answer.text.trim())
  return parts.join(', ') || 'Skipped'
}

// The options a question shows: the AI's, or Yes/No for a yesno question.
const YES_NO = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' },
]
export function optionsOf(question: Question) {
  return question.type === 'yesno' ? YES_NO : question.options
}

// Pick an option: multi toggles it in or out; single and yesno replace the choice (and turn
// "Something else…" off).
export function pickOption(question: Question, answer: Answer, id: string): Answer {
  if (question.type !== 'multi') return { optionIds: [id] }
  const has = answer.optionIds.includes(id)
  return { ...answer, optionIds: has ? answer.optionIds.filter((x) => x !== id) : [...answer.optionIds, id] }
}

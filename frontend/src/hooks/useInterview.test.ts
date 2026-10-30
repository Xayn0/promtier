import { describe, expect, it } from 'vitest'
import type { Question } from '../types.ts'
import {
  currentQuestion,
  initialInterview,
  interviewReducer,
  savedAnswer,
  type InterviewAction,
  type InterviewState,
} from './useInterview.ts'

const q = (id: string): Question => ({
  id,
  type: 'single',
  text: `Question ${id}?`,
  options: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  allowOther: false,
})

function run(actions: InterviewAction[], start: InterviewState = initialInterview) {
  return actions.reduce(interviewReducer, start)
}

// Start, then receive each question in turn and answer it with option 'a'.
function answeredUpTo(ids: string[]): InterviewState {
  let state = run([{ type: 'start', goal: '  A cover letter  ' }])
  for (const id of ids) {
    state = interviewReducer(state, {
      type: 'received',
      requestId: state.requestId,
      response: { done: false, question: q(id) },
    })
    state = interviewReducer(state, { type: 'answer', answer: { optionIds: ['a'] } })
  }
  return state
}

describe('interviewReducer', () => {
  it('starts by loading the first question, with the goal trimmed', () => {
    const state = run([{ type: 'start', goal: '  A cover letter  ' }])
    expect(state).toMatchObject({ status: 'loading', goal: 'A cover letter', history: [] })
  })

  it('advances: each answer is recorded and the next question is fetched', () => {
    const state = answeredUpTo(['q1', 'q2'])
    expect(state.status).toBe('loading')
    expect(state.history.map((h) => h.question.id)).toEqual(['q1', 'q2'])
    expect(state.cursor).toBe(2)
  })

  it('finishes when the AI says done', () => {
    const before = answeredUpTo(['q1'])
    const state = interviewReducer(before, { type: 'received', requestId: before.requestId, response: { done: true } })
    expect(state).toMatchObject({ status: 'done', frontier: 'done' })
  })

  it('back shows the previous question with its answer, without dropping anything yet', () => {
    const at3 = interviewReducer(answeredUpTo(['q1', 'q2']), {
      type: 'received',
      requestId: answeredUpTo(['q1', 'q2']).requestId,
      response: { done: false, question: q('q3') },
    })
    const back = interviewReducer(at3, { type: 'back' })
    expect(back.status).toBe('asking')
    expect(currentQuestion(back)?.id).toBe('q2')
    expect(savedAnswer(back)).toEqual({ optionIds: ['a'] })
    expect(back.history).toHaveLength(2)
  })

  it('keeping the same answer moves forward through the existing questions', () => {
    const at3 = interviewReducer(answeredUpTo(['q1', 'q2']), {
      type: 'received',
      requestId: answeredUpTo(['q1', 'q2']).requestId,
      response: { done: false, question: q('q3') },
    })
    const state = run(
      [
        { type: 'jump', index: 0 },
        { type: 'answer', answer: { optionIds: ['a'] } },
      ],
      at3,
    )
    expect(currentQuestion(state)?.id).toBe('q2')
    expect(state.history).toHaveLength(2)
  })

  it('changing an earlier answer truncates everything after it and asks again', () => {
    const state = run(
      [
        { type: 'jump', index: 0 },
        { type: 'answer', answer: { optionIds: ['b'] } },
      ],
      answeredUpTo(['q1', 'q2', 'q3']),
    )
    expect(state.status).toBe('loading')
    expect(state.history).toEqual([{ question: q('q1'), answer: { optionIds: ['b'] } }])
    expect(state.frontier).toBeNull()
  })

  it('skip records an empty answer', () => {
    let state = run([{ type: 'start', goal: 'x' }])
    state = interviewReducer(state, {
      type: 'received',
      requestId: state.requestId,
      response: { done: false, question: q('q1') },
    })
    state = interviewReducer(state, { type: 'answer', answer: { optionIds: [] } })
    expect(state.history[0].answer).toEqual({ optionIds: [] })
    expect(state.status).toBe('loading')
  })

  it('generate now stops early, from a question or while loading', () => {
    const loading = answeredUpTo(['q1'])
    const state = interviewReducer(loading, { type: 'generate' })
    expect(state.status).toBe('generating')
    expect(state.requestId).toBe(loading.requestId + 1) // the pending question is now stale
    expect(interviewReducer(state, { type: 'generated' }).status).toBe('result')
  })

  it('an error keeps everything, and retry asks again', () => {
    const loading = answeredUpTo(['q1', 'q2'])
    const failed = interviewReducer(loading, { type: 'failed', requestId: loading.requestId, error: 'AI is down' })
    expect(failed).toMatchObject({ status: 'error', error: 'AI is down', retry: 'next', goal: 'A cover letter' })
    expect(failed.history).toHaveLength(2)

    const retried = interviewReducer(failed, { type: 'retry' })
    expect(retried.status).toBe('loading')
    expect(retried.requestId).toBe(failed.requestId + 1)
  })

  it('a failed generate keeps the answers, and retry generates again', () => {
    const generating = run([{ type: 'generate' }], answeredUpTo(['q1']))
    const failed = interviewReducer(generating, { type: 'generateFailed', error: 'nope' })
    expect(failed).toMatchObject({ status: 'error', retry: 'generate' })
    expect(failed.history).toHaveLength(1)
    expect(interviewReducer(failed, { type: 'retry' }).status).toBe('done')
  })

  it('ignores stale responses (an older requestId) after going back', () => {
    const loading = answeredUpTo(['q1', 'q2'])
    const back = interviewReducer(loading, { type: 'back' })
    const late = interviewReducer(back, {
      type: 'received',
      requestId: loading.requestId,
      response: { done: false, question: q('late') },
    })
    expect(late).toBe(back)
    expect(interviewReducer(back, { type: 'failed', requestId: loading.requestId, error: 'x' })).toBe(back)
  })

  it('answering a question marked isLast finishes without asking the AI again', () => {
    let state = run([{ type: 'start', goal: 'x' }])
    state = interviewReducer(state, {
      type: 'received',
      requestId: state.requestId,
      response: { done: false, question: { ...q('final'), isLast: true } },
    })
    const before = state.requestId
    state = interviewReducer(state, { type: 'answer', answer: { optionIds: ['a'] } })
    expect(state).toMatchObject({ status: 'done', frontier: 'done' })
    expect(state.requestId).toBe(before) // no new /next-question request
  })

  it('going back to an isLast question and keeping the answer finishes again', () => {
    let state = run([{ type: 'start', goal: 'x' }])
    state = interviewReducer(state, {
      type: 'received',
      requestId: state.requestId,
      response: { done: false, question: { ...q('final'), isLast: true } },
    })
    state = run(
      [
        { type: 'answer', answer: { optionIds: ['a'] } },
        { type: 'jump', index: 0 },
      ],
      state,
    )
    expect(state.status).toBe('asking')
    state = interviewReducer(state, { type: 'answer', answer: { optionIds: ['a'] } })
    expect(state.status).toBe('done')
  })

  it('editing the goal starts over but keeps the goal text', () => {
    const state = interviewReducer(answeredUpTo(['q1']), { type: 'editGoal' })
    expect(state).toMatchObject({ status: 'goal', goal: 'A cover letter', history: [] })
  })
})

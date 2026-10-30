import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Question } from '../types.ts'
import { nextQuestion } from '../api/client.ts'
import { useInterview, type InterviewConfig } from './useInterview.ts'

// The interview hook with a Hybrid config: the same loop as Multiple choice, started from the
// user's description instead of a goal. nextQuestion is faked (see vi.mock in the Phase 4 tests).
vi.mock('../api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client.ts')>()),
  nextQuestion: vi.fn(),
}))
const nextQuestionMock = vi.mocked(nextQuestion)

afterEach(() => {
  vi.clearAllMocks()
})

const TONE: Question = {
  id: 'tone',
  type: 'single',
  text: 'What tone?',
  options: [{ id: 'formal', label: 'Formal' }],
  allowOther: false,
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function setup(config: InterviewConfig) {
  const onGenerate = vi.fn().mockResolvedValue(true)
  const hook = renderHook(({ cfg }) => useInterview(cfg, onGenerate), { initialProps: { cfg: config } })
  return { ...hook, onGenerate }
}

describe('useInterview (hybrid)', () => {
  it('sends the description as contextText, then generates from text + answers', async () => {
    nextQuestionMock.mockResolvedValueOnce({ done: false, question: TONE }).mockResolvedValueOnce({ done: true })
    const { result, onGenerate } = setup({ mode: 'hybrid', contextText: 'An email to my landlord' })

    act(() => result.current.start())
    await settle()
    expect(nextQuestionMock.mock.calls[0][0]).toEqual({
      mode: 'hybrid',
      contextText: 'An email to my landlord',
      history: [],
    })
    expect(result.current.question?.id).toBe('tone')

    act(() => result.current.answer({ optionIds: ['formal'] }))
    await settle()
    await settle()

    expect(onGenerate).toHaveBeenCalledWith({
      mode: 'hybrid',
      text: 'An email to my landlord',
      history: [{ question: TONE, answer: { optionIds: ['formal'] } }],
    })
    expect(result.current.state.status).toBe('result')
  })

  it('generates straight away when the description needs no questions', async () => {
    nextQuestionMock.mockResolvedValueOnce({ done: true })
    const { result, onGenerate } = setup({ mode: 'hybrid', contextText: 'Everything spelled out', language: 'de' })

    act(() => result.current.start())
    await settle()
    await settle()

    expect(onGenerate).toHaveBeenCalledWith({
      mode: 'hybrid',
      text: 'Everything spelled out',
      history: [],
      language: 'de',
    })
    expect(result.current.state).toMatchObject({ status: 'result', history: [] })
  })

  it('editing the description clears the answers', async () => {
    nextQuestionMock.mockResolvedValue({ done: false, question: TONE })
    const { result } = setup({ mode: 'hybrid', contextText: 'An email' })

    act(() => result.current.start())
    await settle()
    act(() => result.current.answer({ optionIds: ['formal'] }))
    await settle()
    expect(result.current.state.history).toHaveLength(1)

    act(() => result.current.editGoal())
    expect(result.current.state).toMatchObject({ status: 'goal', history: [] })
  })

  it('Multiple choice still sends the goal, not contextText', async () => {
    nextQuestionMock.mockResolvedValueOnce({ done: false, question: TONE })
    const { result } = setup({ mode: 'mcq' })

    act(() => result.current.start('A cover letter'))
    await settle()
    expect(nextQuestionMock.mock.calls[0][0]).toEqual({ mode: 'mcq', goal: 'A cover letter', history: [] })
  })
})

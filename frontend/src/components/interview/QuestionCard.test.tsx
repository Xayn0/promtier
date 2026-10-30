import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Answer, Question } from '../../types.ts'
import QuestionCard from './QuestionCard.tsx'
import { EMPTY_ANSWER } from './answers.ts'

const options = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `o${i + 1}`, label: `Option ${i + 1}` }))

function question(overrides: Partial<Question>): Question {
  return { id: 'q', type: 'single', text: 'Pick one?', options: options(3), allowOther: false, ...overrides }
}

// A small wrapper that owns the answer, like McqMode does, and reports every change.
function Harness({ q, onNext = () => {} }: { q: Question; onNext?: () => void }) {
  const [answer, setAnswer] = useState<Answer>(EMPTY_ANSWER)
  return (
    <>
      <QuestionCard number={3} question={q} answer={answer} onChange={setAnswer} onNext={onNext} footer={null} />
      <output data-testid="answer">{JSON.stringify(answer)}</output>
    </>
  )
}

const answerJson = () => JSON.parse(screen.getByTestId('answer').textContent!)

describe('QuestionCard', () => {
  it('shows "Question N" (no total) and focuses the question heading', () => {
    render(<Harness q={question({})} />)
    expect(screen.getByText('Question 3')).toBeInTheDocument()
    expect(screen.queryByText(/of \d/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pick one?' })).toHaveFocus()
  })

  it('single: picking replaces the choice', () => {
    render(<Harness q={question({})} />)
    fireEvent.click(screen.getByRole('radio', { name: /Option 1/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Option 2/ }))
    expect(answerJson()).toEqual({ optionIds: ['o2'] })
    expect(screen.getByRole('radio', { name: /Option 2/ })).toHaveAttribute('aria-checked', 'true')
  })

  it('multi: options toggle, with a "pick any" hint', () => {
    render(<Harness q={question({ type: 'multi' })} />)
    expect(screen.getByText('Pick any that apply.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /Option 1/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Option 3/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Option 1/ }))
    expect(answerJson()).toEqual({ optionIds: ['o3'] })
  })

  it('yesno: two buttons', () => {
    render(<Harness q={question({ type: 'yesno', options: [] })} />)
    fireEvent.click(screen.getByRole('radio', { name: /No/ }))
    expect(answerJson()).toEqual({ optionIds: ['no'] })
  })

  it('text: a text box', () => {
    render(<Harness q={question({ type: 'text', text: 'Who is it for?', options: [] })} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Who is it for?' }), { target: { value: 'My boss' } })
    expect(answerJson()).toEqual({ optionIds: [], text: 'My boss' })
  })

  it('allowOther adds "Something else…", which reveals a text field', () => {
    render(<Harness q={question({ allowOther: true })} />)
    fireEvent.click(screen.getByRole('radio', { name: /Option 1/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Something else…' }))
    const field = screen.getByRole('textbox', { name: 'Your own answer' })
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'A poem' } })
    expect(answerJson()).toEqual({ optionIds: [], otherText: 'A poem' })
  })

  it('works with any number of options, 0 to 8', () => {
    for (const n of [0, 1, 8]) {
      const { unmount } = render(<Harness q={question({ type: 'multi', options: options(n), allowOther: n === 0 })} />)
      expect(screen.queryAllByRole('checkbox')).toHaveLength(n === 0 ? 1 : n)
      unmount()
    }
  })

  it('number keys pick options and Enter goes next, but not while typing', () => {
    const onNext = vi.fn()
    render(<Harness q={question({ type: 'multi', allowOther: true })} onNext={onNext} />)
    const heading = screen.getByRole('heading')

    fireEvent.keyDown(heading, { key: '2' })
    fireEvent.keyDown(heading, { key: '3' })
    expect(answerJson().optionIds).toEqual(['o2', 'o3'])

    fireEvent.keyDown(heading, { key: 'Enter' })
    expect(onNext).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Something else…' }))
    const field = screen.getByRole('textbox', { name: 'Your own answer' })
    fireEvent.keyDown(field, { key: '1' })
    expect(answerJson().optionIds).toEqual(['o2', 'o3'])
  })
})

import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'
import type { NextQuestionRequest, Question } from '../types.ts'

// The whole app with a fake backend: fetch is replaced by a function that answers like the API.
// The fake asks two questions (the second depends on nothing, to keep it short), then says done.

const QUESTIONS: Question[] = [
  {
    id: 'output',
    type: 'single',
    text: 'What should the AI produce?',
    options: [
      { id: 'email', label: 'Email' },
      { id: 'code', label: 'Code' },
    ],
    allowOther: true,
  },
  // The AI marks its final question, so no extra /next-question call is needed after it.
  { id: 'cta', type: 'yesno', text: 'Include a call to action?', options: [], allowOther: false, isLast: true },
]

function json(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  )
}

const calls: { path: string; body: unknown }[] = []

function fakeFetch(url: string, init: RequestInit) {
  const body = JSON.parse(String(init.body))
  calls.push({ path: url, body })
  if (url === '/api/next-question') {
    const { history = [] } = body as NextQuestionRequest
    const question = QUESTIONS[history.length]
    return json(question ? { done: false, question } : { done: true })
  }
  if (url === '/api/generate') return json({ prompt: `Prompt from ${body.history.length} answers` })
  return json({ error: { code: 'not_found', message: 'nope' } }, 404)
}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  // jsdom lacks these browser APIs that the page uses for layout and scrolling.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // Reduced motion on, so finished prompts show at once (the reveal has its own tests).
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
  Element.prototype.scrollIntoView = () => {}
  window.history.replaceState(null, '', '/?mode=mcq')
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

// Lets pending promises (the fake fetch) settle and React re-render.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

describe('Multiple choice, end to end', () => {
  it('runs the interview to done, generates, and records it in Recent', async () => {
    render(
      <ToastProvider>
        <App />
      </ToastProvider>,
    )

    fireEvent.change(screen.getByLabelText('What do you want the AI to help with?'), {
      target: { value: 'An email to my landlord' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await settle()

    expect(screen.getByRole('heading', { name: 'What should the AI produce?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: /Email/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await settle()

    expect(screen.getByRole('heading', { name: 'Include a call to action?' })).toHaveFocus()
    fireEvent.click(screen.getByRole('radio', { name: /Yes/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await settle()
    await settle()

    // The last question was marked isLast: the prompt was generated straight after it, with only
    // two /next-question calls (one per question).
    expect(calls.filter((c) => c.path === '/api/next-question')).toHaveLength(2)
    const generate = calls.find((c) => c.path === '/api/generate')
    expect(generate?.body).toEqual({
      mode: 'mcq',
      goal: 'An email to my landlord',
      history: [
        { question: QUESTIONS[0], answer: { optionIds: ['email'] } },
        { question: QUESTIONS[1], answer: { optionIds: ['yes'] } },
      ],
    })
    expect(screen.getByText('Prompt from 2 answers')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent (1)' })).toBeInTheDocument()
  })
})

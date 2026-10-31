import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'
import type { NextQuestionRequest, Question } from '../types.ts'

// The whole app with a fake backend (like McqMode.integration.test.tsx). The fake asks one
// question about a short description, and none about a long one.

const TONE: Question = {
  id: 'tone',
  type: 'single',
  text: 'What tone should it have?',
  options: [
    { id: 'formal', label: 'Formal' },
    { id: 'friendly', label: 'Friendly' },
  ],
  allowOther: false,
}

const calls: { path: string; body: Record<string, unknown> }[] = []

function json(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }))
}

function fakeFetch(url: string, init: RequestInit) {
  const body = JSON.parse(String(init.body))
  calls.push({ path: url, body })
  if (url === '/api/next-question') {
    const { contextText = '', history = [] } = body as NextQuestionRequest
    const detailed = contextText.split(' ').length >= 10
    return json(detailed || history.length > 0 ? { done: true } : { done: false, question: TONE })
  }
  if (url === '/api/translate') return json({ english: 'An email to my landlord' })
  return json({ prompt: `Hybrid prompt (${body.history.length} answers)` })
}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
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
  window.history.replaceState(null, '', '/?mode=hybrid')
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const LABEL = "Describe what you need; we'll ask about anything missing"

function renderApp() {
  render(
    <ToastProvider>
      <App />
    </ToastProvider>,
  )
}

describe('Hybrid, end to end', () => {
  it('asks only about the gaps, then generates from the text and the answers', async () => {
    renderApp()
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: 'An email to my landlord' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await settle()

    expect(calls[0].body).toEqual({ mode: 'hybrid', contextText: 'An email to my landlord', history: [] })
    fireEvent.click(screen.getByRole('radio', { name: /Formal/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await settle()
    await settle()

    expect(calls.at(-1)).toMatchObject({
      path: '/api/generate',
      body: { mode: 'hybrid', text: 'An email to my landlord' },
    })
    expect(screen.getByText('Hybrid prompt (1 answers)')).toBeInTheDocument()
    expect(screen.getByText(/Hybrid · just now/)).toBeInTheDocument() // in Recent
  })

  it('a detailed description gets no questions and a note', async () => {
    renderApp()
    fireEvent.change(screen.getByLabelText(LABEL), {
      target: { value: 'A friendly but firm email to my landlord about the heating, short and polite' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await settle()
    await settle()

    expect(screen.getByText('Your description covered everything, so there were no questions.')).toBeInTheDocument()
    expect(screen.getByText('Hybrid prompt (0 answers)')).toBeInTheDocument()
  })

  it('in German: translate, check the English, then the interview gets the English', async () => {
    renderApp()
    fireEvent.click(screen.getByRole('radio', { name: /German/ }))
    fireEvent.change(screen.getByLabelText(/in German/), { target: { value: 'Eine E-Mail an meinen Vermieter' } })
    fireEvent.click(screen.getByRole('button', { name: 'Translate to English' }))
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await settle()
    expect(calls.at(-1)?.body).toMatchObject({ mode: 'hybrid', contextText: 'An email to my landlord' })
    expect(screen.getByText('(translated from German)')).toBeInTheDocument()
  })

  it('Edit goes back to the description and clears the answers', async () => {
    renderApp()
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: 'An email' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await settle()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText(LABEL)).toHaveValue('An email')
  })
})

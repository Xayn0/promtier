// Calls to the FastAPI backend. All endpoints live under /api (proxied to :8000 in dev).

import type {
  GeneratePromptRequest,
  GeneratePromptResponse,
  McqQuestion,
} from '../types.ts'

// FastAPI errors look like { detail: "..." } (or a list of validation errors).
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    if (typeof body.detail === 'string') return body.detail
  } catch {
    // not JSON; fall through
  }
  return `Request failed (${res.status})`
}

export async function health(): Promise<{ status: string }> {
  const res = await fetch('/api/health')
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`)
  return res.json()
}

// TODO (Step 2): POST /api/questions { goal } -> MCQ questions tailored to the goal.
export async function getQuestions(_goal: string): Promise<McqQuestion[]> {
  throw new Error('not implemented')
}

// TODO (Step 2): POST /api/translate { text, language } -> English text.
export async function translate(_text: string, _language: string): Promise<string> {
  throw new Error('not implemented')
}

export async function generatePrompt(
  request: GeneratePromptRequest,
): Promise<GeneratePromptResponse> {
  let res: Response
  try {
    res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
  } catch {
    throw new Error("Can't reach the Promtier API. Is the backend running?")
  }
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.json()
}


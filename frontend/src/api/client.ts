// Calls to the FastAPI backend. All endpoints live under /api (proxied to :8000 in dev).

import type {
  GeneratePromptRequest,
  GeneratePromptResponse,
  McqQuestion,
} from '../types.ts'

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

// TODO (Step 2): POST /api/generate with the mode's request -> the finished prompt.
export async function generatePrompt(
  _request: GeneratePromptRequest,
): Promise<GeneratePromptResponse> {
  throw new Error('not implemented')
}

// Types shared by the frontend. Keep in sync with the request/response shapes in api/routes/.

export type Mode = 'mcq' | 'text' | 'native' | 'hybrid'

// TODO (Step 2): confirm these shapes once the endpoints exist.
export interface McqQuestion {
  id: string
  question: string
  options: string[]
}

export interface McqAnswer {
  questionId: string
  answer: string // one of the options, or free text for "other"
}

export interface GeneratePromptRequest {
  mode: Mode
  answers?: McqAnswer[]
  text?: string
  // TODO: language code for native mode ('de' first, 'ar' later).
  language?: string
}

export interface GeneratePromptResponse {
  prompt: string
  // TODO: maybe also return the English translation for native/hybrid mode.
}

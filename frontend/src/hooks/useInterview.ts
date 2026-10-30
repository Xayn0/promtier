import { useEffect, useReducer } from 'react'
import type {
  Answer,
  GenerateRequest,
  Language,
  NextQuestionRequest,
  NextQuestionResponse,
  QAItem,
  Question,
} from '../types.ts'
import { nextQuestion } from '../api/client.ts'
import { describeError } from '../content/errors.ts'
import { cleanAnswer, sameAnswer } from '../components/interview/answers.ts'

// The plan's Phase 5: the adaptive interview. The AI picks every next question from the answers
// so far, and decides when it has enough: it might ask 2 questions or 20. So nothing here assumes
// a count, a type or a number of options; it just follows what /next-question sends back.
//
// Like the "Your language" flow (useNativeFlow.ts), this is a state machine run by a reducer:
//
//   goal --start--> loading --question--> asking --answer--> loading --> ... --done--> done
//   done --(App generates)--> generating --ok--> result
//   any failed request --> error (everything kept; Retry repeats the request)
//
// The history can be revisited. `cursor` says which question is on screen: an index into
// `history` while looking back, or history.length for the newest, unanswered one (`frontier`).
// Changing an earlier answer TRUNCATES the history after it, because every later question was
// chosen based on that answer and may no longer make sense. Keeping the same answer just moves
// forward through what's already there, without asking the AI again.

export type InterviewStatus = 'goal' | 'loading' | 'asking' | 'done' | 'generating' | 'result' | 'error'

export interface InterviewState {
  status: InterviewStatus
  goal: string
  history: QAItem[]
  // The newest question: a Question waiting for an answer, 'done' when the AI said it has
  // enough, or null when it hasn't been fetched (yet, or again after a truncation).
  frontier: Question | 'done' | null
  cursor: number
  // Bumped for every /next-question request. A response only counts if it carries the current
  // id, so a slow answer to a request the user has moved on from is ignored (a "stale" response).
  requestId: number
  error: string | null
  retry: 'next' | 'generate' | null
}

export type InterviewAction =
  | { type: 'start'; goal: string }
  | { type: 'received'; requestId: number; response: NextQuestionResponse }
  | { type: 'failed'; requestId: number; error: string }
  | { type: 'answer'; answer: Answer } // Next, or Skip with the empty answer
  | { type: 'back' }
  | { type: 'jump'; index: number }
  | { type: 'retry' }
  | { type: 'generate' }
  | { type: 'generated' }
  | { type: 'generateFailed'; error: string }
  | { type: 'editGoal' }

export const initialInterview: InterviewState = {
  status: 'goal',
  goal: '',
  history: [],
  frontier: null,
  cursor: 0,
  requestId: 0,
  error: null,
  retry: null,
}

// The question on screen and its saved answer (only when revisiting an answered one).
export function currentQuestion(state: InterviewState): Question | null {
  if (state.cursor < state.history.length) return state.history[state.cursor].question
  return state.frontier && state.frontier !== 'done' ? state.frontier : null
}

export function savedAnswer(state: InterviewState): Answer | undefined {
  return state.history[state.cursor]?.answer
}

// Arrive at the end of the history: show the frontier question, finish, or fetch a new one.
// If the last answered question was marked isLast, the AI already said it was the final one, so
// the interview is done without asking it again.
function atFrontier(state: InterviewState): InterviewState {
  const cursor = state.history.length
  const lastWasFinal = state.history.at(-1)?.question.isLast === true
  if (state.frontier === 'done' || (!state.frontier && lastWasFinal)) {
    return { ...state, cursor, frontier: 'done', status: 'done' }
  }
  if (state.frontier) return { ...state, cursor, status: 'asking' }
  return { ...state, cursor, status: 'loading', requestId: state.requestId + 1 }
}

// Moving around always cancels a pending question (a new requestId makes its response stale).
function showQuestion(state: InterviewState, index: number): InterviewState {
  const cursor = Math.max(0, Math.min(index, state.history.length))
  const next = { ...state, error: null, retry: null, requestId: state.requestId + 1 }
  return cursor === state.history.length ? atFrontier(next) : { ...next, cursor, status: 'asking' }
}

export function interviewReducer(state: InterviewState, action: InterviewAction): InterviewState {
  switch (action.type) {
    case 'start':
      return { ...initialInterview, goal: action.goal.trim(), status: 'loading', requestId: state.requestId + 1 }

    case 'received':
      if (action.requestId !== state.requestId || state.status !== 'loading') return state // stale
      // `done` is the discriminant of the NextQuestionResponse union (types.ts): checking it tells
      // TypeScript whether `question` exists, so the two shapes can't be mixed up.
      return action.response.done
        ? { ...state, frontier: 'done', status: 'done' }
        : { ...state, frontier: action.response.question, status: 'asking' }

    case 'failed':
      if (action.requestId !== state.requestId || state.status !== 'loading') return state
      return { ...state, status: 'error', error: action.error, retry: 'next' }

    case 'answer': {
      const question = currentQuestion(state)
      if (state.status !== 'asking' || !question) return state
      const answer = cleanAnswer(action.answer)
      const revisiting = state.cursor < state.history.length
      // Same answer as before: just step forward through the existing history.
      if (revisiting && sameAnswer(state.history[state.cursor].answer, answer)) {
        return showQuestion(state, state.cursor + 1)
      }
      // New or changed answer: everything after it is dropped, and the AI is asked again (or, if
      // this was the question marked isLast, the interview is done and the prompt gets written).
      const history = [...state.history.slice(0, state.cursor), { question, answer }]
      return atFrontier({ ...state, history, frontier: null })
    }

    case 'back':
      if (state.cursor === 0 || !['asking', 'loading', 'done', 'error', 'result'].includes(state.status)) return state
      return showQuestion(state, state.cursor - 1)

    case 'jump':
      if (state.status === 'goal' || state.status === 'generating') return state
      return showQuestion(state, action.index)

    case 'retry':
      if (state.status !== 'error') return state
      if (state.retry === 'generate') return { ...state, status: 'done', error: null, retry: null }
      return { ...state, status: 'loading', error: null, retry: null, requestId: state.requestId + 1 }

    case 'generate':
      // "Generate now" can stop the interview early, from any question.
      // A question still loading is cancelled (the new requestId makes its response stale).
      if (!['asking', 'loading', 'done', 'result', 'error'].includes(state.status)) return state
      return { ...state, status: 'generating', error: null, retry: null, requestId: state.requestId + 1 }

    case 'generated':
      return state.status === 'generating' ? { ...state, status: 'result' } : state

    case 'generateFailed':
      return state.status === 'generating'
        ? { ...state, status: 'error', error: action.error, retry: 'generate' }
        : state

    case 'editGoal':
      // Every question depended on the goal, so changing it starts over (the goal text is kept).
      return { ...initialInterview, goal: state.goal, requestId: state.requestId + 1 }
  }
}

// Which mode runs the interview. The question loop is the same; only the starting point differs:
// - mcq:    the user's one-line goal (passed to start());
// - hybrid: the user's own description (Phase 6), sent as context so the AI only asks about
//           what it leaves out. `language` is set when it was written in German and translated.
export type InterviewConfig = { mode: 'mcq' } | { mode: 'hybrid'; contextText: string; language?: Language }

function nextQuestionRequest(config: InterviewConfig, goal: string, history: QAItem[]): NextQuestionRequest {
  return config.mode === 'mcq'
    ? { mode: 'mcq', goal, history }
    : { mode: 'hybrid', contextText: config.contextText, history }
}

function generateRequest(config: InterviewConfig, goal: string, history: QAItem[]): GenerateRequest {
  if (config.mode === 'mcq') return { mode: 'mcq', goal, history }
  const request: GenerateRequest = { mode: 'hybrid', text: config.contextText, history }
  if (config.language) request.language = config.language
  return request
}

// The reducer plus the side effects: fetching questions and generating at the end.
// `onGenerate` is App's submit handler; it resolves to whether the prompt is on screen.
export function useInterview(config: InterviewConfig, onGenerate: (request: GenerateRequest) => Promise<boolean>) {
  const [state, dispatch] = useReducer(interviewReducer, initialInterview)
  const { status, requestId, goal, history } = state

  // Fetch a question whenever the state machine enters `loading` with a new requestId.
  // AbortController: `controller.abort()` cancels the fetch. The cleanup function runs when
  // `status` or `requestId` change (the user went back, jumped, or started over) or on unmount,
  // so an outdated request is really cancelled, not just ignored.
  useEffect(() => {
    if (status !== 'loading') return
    const controller = new AbortController()
    nextQuestion(nextQuestionRequest(config, goal, history), { signal: controller.signal })
      .then((response) => dispatch({ type: 'received', requestId, response }))
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        const { title, message } = describeError(e)
        dispatch({ type: 'failed', requestId, error: `${title}. ${message}` })
      })
    return () => controller.abort()
    // config, goal and history are fixed for a given requestId, so they don't need to re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, requestId])

  async function generate() {
    if (status === 'goal' || status === 'generating') return
    dispatch({ type: 'generate' })
    const ok = await onGenerate(generateRequest(config, goal, history))
    dispatch(ok ? { type: 'generated' } : { type: 'generateFailed', error: "Couldn't write the prompt." })
  }

  // When the AI says it has enough, generate straight away.
  useEffect(() => {
    if (status === 'done') generate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  return {
    state,
    question: currentQuestion(state),
    savedAnswer: savedAnswer(state),
    // MCQ passes its goal; Hybrid has none (its description is in the config).
    start: (text = '') => dispatch({ type: 'start', goal: text }),
    answer: (answer: Answer) => dispatch({ type: 'answer', answer }),
    back: () => dispatch({ type: 'back' }),
    jump: (index: number) => dispatch({ type: 'jump', index }),
    retry: () => dispatch({ type: 'retry' }),
    generateNow: generate,
    // Back to the start, clearing the answers (MCQ: "Change goal"; Hybrid: editing the text).
    editGoal: () => dispatch({ type: 'editGoal' }),
  }
}

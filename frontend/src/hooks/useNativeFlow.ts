import { useReducer } from 'react'
import type { Language } from '../types.ts'
import { translate } from '../api/client.ts'
import { describeError } from '../content/errors.ts'

// "Your language" is a multi-step UI: write in German, translate, check the English, generate.
// Instead of several booleans (isTranslating, hasTranslation, isGenerating...) that could
// contradict each other, the flow is a small *state machine*: it is always in exactly one
// `step`, and only the transitions listed in the reducer below can move it.
//
//   input       --translate-->  translating  --ok-->  review   (fail: back to input, with the error)
//   review/done --generate-->   generating   --ok-->  done     (fail: back to review)
//   review/done --back-->       input
//   done        --edit the English-->  review (the prompt on screen is now out of date)
//
// useReducer is like useState for this: the component calls dispatch({ type: ... }) and the
// reducer, a plain function (state, action) => new state, decides what the next state is. Being
// a plain function also makes every transition easy to test without rendering anything.

export type NativeStep = 'input' | 'translating' | 'review' | 'generating' | 'done'

export interface NativeFlowState {
  step: NativeStep
  english: string // the translation, as the user has edited it
  error: string | null // the translate error (generate errors are shown by App)
}

export type NativeFlowAction =
  | { type: 'translate' }
  | { type: 'translated'; english: string }
  | { type: 'translateFailed'; error: string }
  | { type: 'editEnglish'; english: string }
  | { type: 'back' }
  | { type: 'generate' }
  | { type: 'generated' }
  | { type: 'generateFailed' }

export const initialNativeFlow: NativeFlowState = { step: 'input', english: '', error: null }

export function nativeFlowReducer(state: NativeFlowState, action: NativeFlowAction): NativeFlowState {
  switch (action.type) {
    case 'translate':
      return state.step === 'input' ? { ...state, step: 'translating', error: null } : state
    case 'translated':
      return state.step === 'translating' ? { step: 'review', english: action.english, error: null } : state
    case 'translateFailed':
      // Back to the input with the error; the German text is untouched (it lives in the draft).
      return state.step === 'translating' ? { ...state, step: 'input', error: action.error } : state
    case 'editEnglish':
      // Editing after a prompt was made means the prompt is out of date: back to review.
      return state.step === 'review' || state.step === 'done'
        ? { ...state, step: 'review', english: action.english }
        : state
    case 'back':
      return state.step === 'review' || state.step === 'done' ? { ...state, step: 'input', error: null } : state
    case 'generate':
      return state.step === 'review' || state.step === 'done' ? { ...state, step: 'generating' } : state
    case 'generated':
      return state.step === 'generating' ? { ...state, step: 'done' } : state
    case 'generateFailed':
      // Stay on the English (still editable) so the user can try again.
      return state.step === 'generating' ? { ...state, step: 'review' } : state
  }
}

// The reducer plus the two async steps. This is the shared translate step: "Your language"
// (Phase 4) and Hybrid in German (Phase 6) both use it. `onConfirm` is what happens with the
// checked English, and resolves to whether it worked: "Your language" generates the prompt from
// it; Hybrid starts its interview with it. `onTranslateError` lets the component show a toast as
// well as the inline error.
export function useNativeFlow(
  language: Language,
  onConfirm: (english: string) => Promise<boolean>,
  onTranslateError: (message: string) => void = () => {},
) {
  const [state, dispatch] = useReducer(nativeFlowReducer, initialNativeFlow)

  async function runTranslate(text: string) {
    if (state.step !== 'input' || !text.trim()) return
    dispatch({ type: 'translate' })
    try {
      const res = await translate({ text: text.trim(), language })
      dispatch({ type: 'translated', english: res.english })
    } catch (e) {
      const { title, message: detail } = describeError(e)
      const message = `${title}. ${detail}`
      dispatch({ type: 'translateFailed', error: message })
      onTranslateError(message)
    }
  }

  // The reducer's "generate" steps mean "use the English": generating, or starting Hybrid's
  // interview. The names stay from Phase 4, where generating was the only use.
  async function runConfirm() {
    const english = state.english.trim()
    if ((state.step !== 'review' && state.step !== 'done') || !english) return
    dispatch({ type: 'generate' })
    const ok = await onConfirm(english)
    dispatch({ type: ok ? 'generated' : 'generateFailed' })
  }

  return {
    state,
    translate: runTranslate,
    confirm: runConfirm,
    editEnglish: (english: string) => dispatch({ type: 'editEnglish', english }),
    back: () => dispatch({ type: 'back' }),
  }
}

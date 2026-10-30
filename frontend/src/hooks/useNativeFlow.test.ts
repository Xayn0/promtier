import { describe, expect, it } from 'vitest'
import { initialNativeFlow, nativeFlowReducer, type NativeFlowAction, type NativeFlowState } from './useNativeFlow.ts'

// The reducer is a plain function, so the state machine is tested by feeding it actions.
function run(actions: NativeFlowAction[], start: NativeFlowState = initialNativeFlow) {
  return actions.reduce(nativeFlowReducer, start)
}

describe('nativeFlowReducer', () => {
  it('goes input → translating → review → generating → done', () => {
    let state = initialNativeFlow
    const steps: string[] = [state.step]
    for (const action of [
      { type: 'translate' },
      { type: 'translated', english: 'Plan a party' },
      { type: 'generate' },
      { type: 'generated' },
    ] satisfies NativeFlowAction[]) {
      state = nativeFlowReducer(state, action)
      steps.push(state.step)
    }
    expect(steps).toEqual(['input', 'translating', 'review', 'generating', 'done'])
    expect(state.english).toBe('Plan a party')
  })

  it('a failed translation goes back to the input with the error', () => {
    const state = run([{ type: 'translate' }, { type: 'translateFailed', error: 'AI is down' }])
    expect(state).toMatchObject({ step: 'input', error: 'AI is down' })
  })

  it('a failed generate goes back to review and keeps the edited English', () => {
    const state = run([
      { type: 'translate' },
      { type: 'translated', english: 'draft' },
      { type: 'editEnglish', english: 'my edit' },
      { type: 'generate' },
      { type: 'generateFailed' },
    ])
    expect(state).toMatchObject({ step: 'review', english: 'my edit' })
  })

  it('editing after done goes back to review; back goes to the input', () => {
    const done = run([
      { type: 'translate' },
      { type: 'translated', english: 'a' },
      { type: 'generate' },
      { type: 'generated' },
    ])
    expect(nativeFlowReducer(done, { type: 'editEnglish', english: 'b' })).toMatchObject({
      step: 'review',
      english: 'b',
    })
    expect(nativeFlowReducer(done, { type: 'back' }).step).toBe('input')
  })

  it('ignores actions that make no sense in the current step', () => {
    expect(run([{ type: 'generate' }])).toBe(initialNativeFlow)
    expect(run([{ type: 'translated', english: 'x' }])).toBe(initialNativeFlow)
    const translating = run([{ type: 'translate' }])
    expect(nativeFlowReducer(translating, { type: 'translate' })).toBe(translating)
  })
})

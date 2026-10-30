import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import { describeError, ERROR_COPY, type ErrorCode } from './errors.ts'

describe('error copy', () => {
  // Each code the API (or the client) can produce, and the title the user sees for it.
  it.each([
    ['network', "Can't reach Promtier", true],
    ['rate_limited', 'Too many requests', true],
    ['payload_too_large', "That's too much at once", false],
    ['upstream', "The AI didn't answer properly", true],
    ['missing_key', "Promtier isn't set up yet", false],
    ['validation', 'Check your input', false],
    ['internal', 'Something broke on our side', true],
  ] satisfies [ErrorCode, string, boolean][])('%s → "%s"', (code, title, retry) => {
    const described = describeError(new ApiError(code, 'server text', 500))
    expect(described).toMatchObject({ code, title, retry })
    if (code !== 'validation') expect(described.message).toBe(ERROR_COPY[code].message)
  })

  it('validation keeps the server message, which names the problem', () => {
    const described = describeError(new ApiError('validation', 'String should have at most 4000 characters', 422))
    expect(described.message).toBe('String should have at most 4000 characters')
  })

  it('unknown codes and non-API errors fall back to "unknown"', () => {
    expect(describeError(new ApiError('teapot', 'x', 418)).code).toBe('unknown')
    expect(describeError(new Error('boom'))).toMatchObject({ code: 'unknown', title: 'Something went wrong' })
  })
})

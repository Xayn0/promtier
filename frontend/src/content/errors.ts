// Every error the user can see, keyed by the backend's error code (api/errors.py) plus the two
// the frontend adds itself ('network' when the API can't be reached, 'unknown' for anything
// else). One place to edit the wording; components call describeError() instead of writing
// their own messages.

import { ApiError } from '../api/client.ts'

export type ErrorCode =
  'network' | 'rate_limited' | 'payload_too_large' | 'upstream' | 'missing_key' | 'validation' | 'internal' | 'unknown'

interface ErrorCopy {
  title: string
  message: string
  // Whether trying the same thing again can help (it can't when the server has no AI key).
  retry: boolean
}

export const ERROR_COPY: Record<ErrorCode, ErrorCopy> = {
  network: {
    title: "Can't reach Promtier",
    message: 'Check your internet connection, then try again.',
    retry: true,
  },
  rate_limited: {
    title: 'Too many requests',
    message: "You've sent a lot of requests in a short time. Wait a minute, then try again.",
    retry: true,
  },
  payload_too_large: {
    title: "That's too much at once",
    message: 'What you sent is bigger than Promtier accepts. Shorten your text and try again.',
    retry: false,
  },
  upstream: {
    title: "The AI didn't answer properly",
    message: 'The AI service had a hiccup. Trying again usually works.',
    retry: true,
  },
  missing_key: {
    title: "Promtier isn't set up yet",
    message: "No AI provider is configured on the server, so prompts can't be written right now.",
    retry: false,
  },
  validation: {
    title: 'Check your input',
    message: "Something in what you sent isn't right.",
    retry: false,
  },
  internal: {
    title: 'Something broke on our side',
    message: "It's not you. Try again in a moment.",
    retry: true,
  },
  unknown: {
    title: 'Something went wrong',
    message: 'Please try again.',
    retry: true,
  },
}

export interface DescribedError extends ErrorCopy {
  code: ErrorCode
}

function isErrorCode(code: string): code is ErrorCode {
  return code in ERROR_COPY
}

// Turn anything a failed call threw into the copy above. For validation errors the server's own
// message is more useful (it names the problem, e.g. "String should have at most 4000
// characters"), so it replaces the generic one.
export function describeError(error: unknown): DescribedError {
  const code = error instanceof ApiError && isErrorCode(error.code) ? error.code : 'unknown'
  const copy = ERROR_COPY[code]
  if (code === 'validation' && error instanceof ApiError && error.message) {
    return { code, ...copy, message: error.message }
  }
  return { code, ...copy }
}

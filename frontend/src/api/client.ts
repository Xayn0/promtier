// Calls to the FastAPI backend. All endpoints live under /api (proxied to :8000 in dev).

import type {
  ApiErrorBody,
  GenerateRequest,
  GenerateResponse,
  NextQuestionRequest,
  NextQuestionResponse,
  TranslateRequest,
  TranslateResponse,
} from '../types.ts'

// Every failed call throws one of these. `code` is the backend's error code (validation,
// payload_too_large, rate_limited, missing_key, upstream, internal), or 'network' when the API
// can't be reached. content/errors.ts has the wording the user sees for each.
// `message` is safe to show to the user.
export class ApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

function isErrorBody(body: unknown): body is ApiErrorBody {
  const error = (body as ApiErrorBody | null)?.error
  return typeof error?.code === 'string' && typeof error.message === 'string'
}

// Optional per-call settings. `signal` comes from an AbortController: calling controller.abort()
// cancels the request (see hooks/useInterview.ts, which cancels a question that's no longer wanted).
export interface RequestOptions {
  signal?: AbortSignal
}

async function request<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: options.signal,
    })
  } catch (e) {
    // A cancelled request isn't a network problem: pass the AbortError on so callers can ignore it.
    if (options.signal?.aborted) throw e
    throw new ApiError('network', "Can't reach the Promtier API. Is the backend running?", 0)
  }

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    // not JSON (e.g. a proxy error page); handled below
  }

  if (!res.ok) {
    if (isErrorBody(data)) throw new ApiError(data.error.code, data.error.message, res.status)
    throw new ApiError('unknown', `Request failed (${res.status})`, res.status)
  }
  // A 200 that isn't a JSON object (e.g. the SPA's index.html served for a mis-routed /api path)
  // would otherwise reach the caller as null and crash it on `res.prompt`.
  if (data === null || typeof data !== 'object') {
    throw new ApiError('unknown', 'The API sent an unexpected response.', res.status)
  }
  return data as T
}

export function health(): Promise<{ status: string }> {
  return request('/health')
}

export function generatePrompt(req: GenerateRequest): Promise<GenerateResponse> {
  return request('/generate', req)
}

export function nextQuestion(req: NextQuestionRequest, options?: RequestOptions): Promise<NextQuestionResponse> {
  return request('/next-question', req, options)
}

export function translate(req: TranslateRequest): Promise<TranslateResponse> {
  return request('/translate', req)
}

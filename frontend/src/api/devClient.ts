// Typed fetch client for Promtier 2.0 Developer Console (/api/health, /api/auth/*, /api/dev/*).
// All calls target same-origin `/api/...` so strict CSP `connect-src 'self'` stays intact.

import { ApiError } from './client.ts'
import type {
  ApiErrorBody,
  ApiKey,
  ApiKeyCreate,
  ApiKeySecret,
  AppendMessageRequest,
  AppendMessagesResponse,
  AuthCredentials,
  AuthSession,
  AuthUser,
  ConversationDetail,
  ConversationSummary,
  DeleteConversationResponse,
  HealthResponse,
  PlaygroundRewriteRequest,
  Profile,
  ProfileCreate,
  ProfileUpdate,
  RewriteResponse,
} from '../types.ts'

function isErrorBody(body: unknown): body is ApiErrorBody {
  const error = (body as ApiErrorBody | null)?.error
  return typeof error?.code === 'string' && typeof error.message === 'string'
}

interface DevRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  token?: string
  body?: unknown
  signal?: AbortSignal
}

async function devRequest<T>(path: string, options: DevRequestOptions = {}): Promise<T> {
  const { method = 'GET', token, body, signal } = options
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: Object.keys(headers).length ? headers : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError('network', "Can't reach the Promtier API. Is the backend running?", 0)
  }

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    // Non-JSON response handled below.
  }

  if (!res.ok) {
    if (isErrorBody(data)) throw new ApiError(data.error.code, data.error.message, res.status)
    throw new ApiError('unknown', `Request failed (${res.status})`, res.status)
  }
  if (data === null || typeof data !== 'object') {
    throw new ApiError('unknown', 'The API sent an unexpected response.', res.status)
  }
  return data as T
}

// ---- Meta ----

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return devRequest('/health', { signal })
}

// ---- Auth ----

export function signUp(credentials: AuthCredentials): Promise<AuthSession> {
  return devRequest('/auth/signup', { method: 'POST', body: credentials })
}

export function signIn(credentials: AuthCredentials): Promise<AuthSession> {
  return devRequest('/auth/signin', { method: 'POST', body: credentials })
}

export function refreshSession(refreshToken: string): Promise<AuthSession> {
  return devRequest('/auth/refresh', { method: 'POST', body: { refreshToken } })
}

export function signOut(token: string): Promise<{ ok: boolean }> {
  return devRequest('/auth/signout', { method: 'POST', token })
}

export function getMe(token: string): Promise<{ user: AuthUser }> {
  return devRequest('/auth/me', { token })
}

// ---- Profiles ----

export function listProfiles(token: string): Promise<Profile[]> {
  return devRequest('/dev/profiles', { token })
}

export function createProfile(token: string, body: ProfileCreate): Promise<Profile> {
  return devRequest('/dev/profiles', { method: 'POST', token, body })
}

export function updateProfile(token: string, id: string, body: ProfileUpdate): Promise<Profile> {
  return devRequest(`/dev/profiles/${encodeURIComponent(id)}`, { method: 'PATCH', token, body })
}

export function deleteProfile(token: string, id: string): Promise<{ deleted: boolean }> {
  return devRequest(`/dev/profiles/${encodeURIComponent(id)}`, { method: 'DELETE', token })
}

// ---- API keys ----

export function listApiKeys(token: string): Promise<ApiKey[]> {
  return devRequest('/dev/keys', { token })
}

export function createApiKey(token: string, body: ApiKeyCreate): Promise<ApiKeySecret> {
  return devRequest('/dev/keys', { method: 'POST', token, body })
}

export function rotateApiKey(token: string, id: string): Promise<ApiKeySecret> {
  return devRequest(`/dev/keys/${encodeURIComponent(id)}/rotate`, { method: 'POST', token })
}

export function revokeApiKey(token: string, id: string): Promise<{ revoked: boolean }> {
  return devRequest(`/dev/keys/${encodeURIComponent(id)}`, { method: 'DELETE', token })
}

// ---- Conversations ----

export function listConversations(
  token: string,
  params: { profileId?: string; limit?: number } = {},
): Promise<ConversationSummary[]> {
  const query = new URLSearchParams()
  if (params.profileId) query.set('profileId', params.profileId)
  if (params.limit !== undefined) query.set('limit', String(params.limit))
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return devRequest(`/dev/conversations${suffix}`, { token })
}

export function getConversation(token: string, id: string): Promise<ConversationDetail> {
  return devRequest(`/dev/conversations/${encodeURIComponent(id)}`, { token })
}

export function deleteConversation(token: string, id: string, resetOnly = false): Promise<DeleteConversationResponse> {
  const query = resetOnly ? '?resetOnly=true' : ''
  return devRequest(`/dev/conversations/${encodeURIComponent(id)}${query}`, { method: 'DELETE', token })
}

// ---- Playground ----

export function playgroundRewrite(token: string, body: PlaygroundRewriteRequest): Promise<RewriteResponse> {
  return devRequest('/dev/playground/rewrite', { method: 'POST', token, body })
}

export function appendPlaygroundMessage(
  token: string,
  conversationId: string,
  body: AppendMessageRequest,
): Promise<AppendMessagesResponse> {
  return devRequest(`/dev/playground/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    token,
    body,
  })
}

import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../api/client.ts'
import * as devApi from '../api/devClient.ts'
import type { AuthCredentials, AuthSession, AuthUser } from '../types.ts'

// Developer Console session state stored in sessionStorage so refreshing `/developers` stays signed
// in for the current browser tab, while `/` never touches auth or calls `/api/auth/*`.

const SESSION_KEY = 'promtier:dev-session'

export interface StoredSession {
  accessToken: string
  refreshToken: string
  user: AuthUser
}

function isStoredSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<StoredSession>
  return (
    typeof candidate.accessToken === 'string' &&
    candidate.accessToken.length > 0 &&
    typeof candidate.refreshToken === 'string' &&
    typeof candidate.user?.id === 'string' &&
    typeof candidate.user?.email === 'string'
  )
}

function readSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isStoredSession(parsed) ? parsed : null
  } catch {
    return null
  }
}

function writeSession(session: StoredSession | null): void {
  try {
    if (session === null) {
      window.sessionStorage.removeItem(SESSION_KEY)
    } else {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
    }
  } catch {
    // Blocked or full sessionStorage: keep session in memory for this page view.
  }
}

function toStoredSession(session: AuthSession): StoredSession {
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    user: session.user,
  }
}

export interface UseAuthResult {
  session: StoredSession | null
  user: AuthUser | null
  signIn: (credentials: AuthCredentials) => Promise<StoredSession>
  signUp: (credentials: AuthCredentials) => Promise<StoredSession>
  signOut: () => Promise<void>
  withAuth: <T>(request: (token: string) => Promise<T>) => Promise<T>
}

export function useAuth(): UseAuthResult {
  const [session, setSessionState] = useState<StoredSession | null>(readSession)
  const sessionRef = useRef<StoredSession | null>(session)
  // Deduplicate concurrent refresh attempts when parallel console requests expire at once.
  const refreshInFlightRef = useRef<Promise<StoredSession> | null>(null)

  const commitSession = useCallback((next: StoredSession | null) => {
    sessionRef.current = next
    writeSession(next)
    setSessionState(next)
  }, [])

  const signIn = useCallback(
    async (credentials: AuthCredentials) => {
      const next = toStoredSession(await devApi.signIn(credentials))
      commitSession(next)
      return next
    },
    [commitSession],
  )

  const signUp = useCallback(
    async (credentials: AuthCredentials) => {
      const next = toStoredSession(await devApi.signUp(credentials))
      commitSession(next)
      return next
    },
    [commitSession],
  )

  const signOut = useCallback(async () => {
    const token = sessionRef.current?.accessToken
    commitSession(null)
    if (token) {
      try {
        await devApi.signOut(token)
      } catch {
        // Local session is already cleared; ignore network/revocation errors on sign-out.
      }
    }
  }, [commitSession])

  const withAuth = useCallback(
    async <T>(request: (token: string) => Promise<T>): Promise<T> => {
      const current = sessionRef.current
      if (!current) {
        throw new ApiError('unauthorized', 'Sign in to continue.', 401)
      }
      try {
        return await request(current.accessToken)
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401 || !current.refreshToken) {
          throw err
        }
        let next: StoredSession
        try {
          if (!refreshInFlightRef.current) {
            refreshInFlightRef.current = devApi
              .refreshSession(current.refreshToken)
              .then((refreshed) => {
                const stored = toStoredSession(refreshed)
                commitSession(stored)
                return stored
              })
              .finally(() => {
                refreshInFlightRef.current = null
              })
          }
          next = await refreshInFlightRef.current
        } catch {
          commitSession(null)
          throw err
        }
        try {
          return await request(next.accessToken)
        } catch (retryErr) {
          if (retryErr instanceof ApiError && retryErr.status === 401) {
            commitSession(null)
          }
          throw retryErr
        }
      }
    },
    [commitSession],
  )

  return {
    session,
    user: session?.user ?? null,
    signIn,
    signUp,
    signOut,
    withAuth,
  }
}

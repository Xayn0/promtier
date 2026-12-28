import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import ToastProvider from '../components/toast/ToastProvider.tsx'
import type { ApiKey, ConversationSummary, Profile } from '../types.ts'
import DevelopersPage from './DevelopersPage.tsx'

async function violations() {
  const results = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })
  return results.violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface MockBackendState {
  profiles: Profile[]
  keys: ApiKey[]
  conversations: ConversationSummary[]
  rewriteCalls: Record<string, unknown>[]
  appendCalls: Record<string, unknown>[]
  deleteConversationCalls: string[]
  refreshCalls: number
  expireFirstProfilesRequest?: boolean
}

function createMockFetch(state: MockBackendState) {
  let profileSeq = 1
  let keySeq = 1
  let expiredOnce = false

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:5173')
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null

    if (url.pathname === '/api/health' && method === 'GET') {
      return jsonResponse({ status: 'ok', version: '2.0.0', apiBaseUrl: 'https://api.promtier.test' })
    }

    if (url.pathname === '/api/auth/signup' && method === 'POST') {
      return jsonResponse(
        {
          accessToken: 'tok_initial',
          refreshToken: 'ref_initial',
          expiresIn: 3600,
          user: { id: 'usr_1', email: String(body?.email ?? 'dev@example.com') },
        },
        201,
      )
    }

    if (url.pathname === '/api/auth/signin' && method === 'POST') {
      return jsonResponse({
        accessToken: 'tok_signin',
        refreshToken: 'ref_signin',
        expiresIn: 3600,
        user: { id: 'usr_1', email: String(body?.email ?? 'dev@example.com') },
      })
    }

    if (url.pathname === '/api/auth/refresh' && method === 'POST') {
      state.refreshCalls += 1
      return jsonResponse({
        accessToken: 'tok_refreshed',
        refreshToken: 'ref_refreshed',
        expiresIn: 3600,
        user: { id: 'usr_1', email: 'dev@example.com' },
      })
    }

    if (url.pathname === '/api/auth/signout' && method === 'POST') {
      return jsonResponse({ ok: true })
    }

    if (url.pathname === '/api/dev/profiles' && method === 'GET') {
      if (state.expireFirstProfilesRequest && !expiredOnce) {
        expiredOnce = true
        return jsonResponse({ error: { code: 'unauthorized', message: 'Token expired' } }, 401)
      }
      return jsonResponse(state.profiles)
    }

    if (url.pathname === '/api/dev/profiles' && method === 'POST') {
      const created: Profile = {
        id: `prof_${profileSeq++}`,
        name: String(body?.name ?? ''),
        description: String(body?.description ?? ''),
        guideline: String(body?.guideline ?? ''),
        outputMode: (body?.outputMode as Profile['outputMode']) ?? 'instruction',
        languageMode: (body?.languageMode as Profile['languageMode']) ?? 'preserve',
        defaultTier: (body?.defaultTier as Profile['defaultTier']) ?? 'balanced',
        maxContextTokens: Number(body?.maxContextTokens ?? 128000),
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }
      state.profiles = [created, ...state.profiles]
      return jsonResponse(created, 201)
    }

    if (url.pathname.startsWith('/api/dev/profiles/') && method === 'DELETE') {
      const id = url.pathname.split('/').pop()!
      state.profiles = state.profiles.filter((p) => p.id !== id)
      state.keys = state.keys.map((k) => (k.profileId === id ? { ...k, revokedAt: '2026-01-02T00:00:00Z' } : k))
      return jsonResponse({ deleted: true })
    }

    if (url.pathname === '/api/dev/keys' && method === 'GET') {
      return jsonResponse(state.keys)
    }

    if (url.pathname === '/api/dev/keys' && method === 'POST') {
      const id = `key_${keySeq++}`
      const created: ApiKey = {
        id,
        name: String(body?.name ?? ''),
        profileId: (body?.profileId as string | null) ?? null,
        keyPrefix: `pmt_live_${id}`,
        rateLimitPerMinute: Number(body?.rateLimitPerMinute ?? 60),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: '2026-01-01T00:00:00Z',
      }
      state.keys = [created, ...state.keys]
      return jsonResponse({ ...created, apiKey: `pmt_live_secret_${id}_abcdef` }, 201)
    }

    if (url.pathname.endsWith('/rotate') && method === 'POST') {
      const oldId = url.pathname.split('/')[4]
      const existing = state.keys.find((k) => k.id === oldId)
      const newId = `key_${keySeq++}`
      const rotated: ApiKey = {
        id: newId,
        name: existing?.name ?? 'Rotated key',
        profileId: existing?.profileId ?? null,
        keyPrefix: `pmt_live_${newId}`,
        rateLimitPerMinute: existing?.rateLimitPerMinute ?? 60,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: '2026-01-02T00:00:00Z',
      }
      state.keys = [
        rotated,
        ...state.keys.map((k) => (k.id === oldId ? { ...k, revokedAt: '2026-01-02T00:00:00Z' } : k)),
      ]
      return jsonResponse({ ...rotated, apiKey: `pmt_live_rotated_${newId}_xyz789` })
    }

    if (url.pathname.startsWith('/api/dev/keys/') && method === 'DELETE') {
      const id = url.pathname.split('/').pop()!
      state.keys = state.keys.map((k) => (k.id === id ? { ...k, revokedAt: '2026-01-03T00:00:00Z' } : k))
      return jsonResponse({ revoked: true })
    }

    if (url.pathname === '/api/dev/conversations' && method === 'GET') {
      return jsonResponse(state.conversations)
    }

    if (url.pathname === '/api/dev/playground/rewrite' && method === 'POST') {
      state.rewriteCalls.push(body ?? {})
      const turnCount = state.rewriteCalls.length
      const messageCount = turnCount + state.appendCalls.length
      const convId = String(body?.conversationId ?? 'conv_live_1')
      return jsonResponse({
        rewrittenPrompt: `Refined turn ${turnCount}: ${String(body?.prompt ?? '')}`,
        conversationId: convId,
        externalId: null,
        profileId: String(body?.profileId ?? 'prof_1'),
        turnCount,
        messageCount,
        tier: (body?.tier as string) ?? 'balanced',
        provider: 'mock',
        model: 'mock-balanced',
        contextCompacted: false,
        usage: { promptTokens: 42, completionTokens: 18, totalTokens: 60, estimatedInputTokens: 40 },
        requestId: `req_${turnCount}`,
        latencyMs: 120,
      })
    }

    if (url.pathname.startsWith('/api/dev/playground/conversations/') && url.pathname.endsWith('/messages')) {
      state.appendCalls.push(body ?? {})
      const convId = url.pathname.split('/')[5]
      const seq = state.rewriteCalls.length + state.appendCalls.length
      return jsonResponse(
        {
          conversationId: convId,
          appendedCount: 1,
          turnCount: state.rewriteCalls.length,
          messageCount: seq,
          totalTokensEst: 120,
          messages: [
            {
              id: `msg_asst_${seq}`,
              seq,
              role: 'assistant',
              content: String(body?.content ?? ''),
              metadata: (body?.metadata as Record<string, unknown> | null) ?? null,
              tokenEst: 30,
              createdAt: '2026-01-01T00:01:00Z',
            },
          ],
        },
        201,
      )
    }

    if (url.pathname.startsWith('/api/dev/conversations/') && method === 'DELETE') {
      const id = url.pathname.split('/').pop()!
      const resetOnly = url.searchParams.get('resetOnly') === 'true'
      state.deleteConversationCalls.push(`${id}:${resetOnly ? 'reset' : 'delete'}`)
      return jsonResponse({ conversationId: id, deleted: !resetOnly, reset: resetOnly })
    }

    return jsonResponse({ error: { code: 'not_found', message: `Unhandled ${method} ${url.pathname}` } }, 404)
  })
}

function renderConsole() {
  return render(
    <ToastProvider>
      <DevelopersPage onBack={() => {}} />
    </ToastProvider>,
  )
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/developers')
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('Developer Console', () => {
  it('keeps the anonymous root route free of auth and health requests', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    window.history.replaceState(null, '', '/')

    render(
      <ToastProvider>
        <App />
      </ToastProvider>,
    )

    expect(screen.getByRole('heading', { name: 'What do you want the AI to do?' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Developers' })).toHaveAttribute('href', '/developers')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('supports auth tabs, account signup, profile creation with starter, API key lifecycle, and multi-turn playground', async () => {
    const state: MockBackendState = {
      profiles: [],
      keys: [],
      conversations: [],
      rewriteCalls: [],
      appendCalls: [],
      deleteConversationCalls: [],
      refreshCalls: 0,
    }
    vi.stubGlobal('fetch', createMockFetch(state))

    renderConsole()

    // Signed-out accessibility check.
    expect(screen.getByRole('heading', { name: 'Developer Console' })).toBeInTheDocument()
    expect(screen.getByText(/Regular Promtier users never need an account/i)).toBeInTheDocument()
    expect(await violations()).toEqual([])

    // Switch to Create account tab and sign up.
    fireEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    expect(screen.getByRole('heading', { name: 'Create a developer account' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'builder@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'supersecret123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    })

    // Signed-in console renders email + live apiBaseUrl from /api/health.
    expect(await screen.findByText('Signed in as builder@example.com')).toBeInTheDocument()
    expect(screen.getByText('https://api.promtier.test')).toBeInTheDocument()
    expect(await violations()).toEqual([])

    // Profiles tab: Load starter template and create profile.
    fireEvent.click(screen.getByRole('button', { name: 'Load starter template' }))
    expect(screen.getByLabelText('Profile name')).toHaveValue('App Prompt Refiner')
    expect(screen.getByLabelText('Output mode')).toHaveValue('instruction')
    expect(screen.getByLabelText('Language mode')).toHaveValue('preserve')
    expect(screen.getByLabelText('Default tier')).toHaveValue('balanced')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create profile' }))
    })
    expect(await screen.findByRole('heading', { name: 'App Prompt Refiner' })).toBeInTheDocument()
    expect(screen.getByText('prof_1')).toBeInTheDocument()

    // API keys tab: create key -> one-time paper reveal -> rotate -> revoke.
    fireEvent.click(screen.getByRole('tab', { name: 'API keys' }))
    fireEvent.change(screen.getByLabelText('Key name'), { target: { value: 'Backend Prod' } })
    fireEvent.change(screen.getByLabelText('Pinned profile (optional)'), { target: { value: 'prof_1' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create API key' }))
    })

    const revealPanel = await screen.findByRole('region', { name: 'New API key' })
    expect(within(revealPanel).getByText(/Shown once — store it on your server only/i)).toBeInTheDocument()
    expect(within(revealPanel).getByText('pmt_live_secret_key_1_abcdef')).toBeInTheDocument()
    expect(await violations()).toEqual([])

    // Rotate key -> reveals rotated secret.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    })
    expect(await screen.findByText('pmt_live_rotated_key_2_xyz789')).toBeInTheDocument()

    // Revoke active rotated key.
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm revoke' }))
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
    })

    // Playground tab: validate JSON context, rewrite turn 1, record assistant reply, rewrite turn 2, reset.
    fireEvent.click(screen.getByRole('tab', { name: 'Playground' }))
    fireEvent.change(screen.getByLabelText('Runtime context (optional JSON)'), { target: { value: '{bad json' } })
    fireEvent.change(screen.getByLabelText('User prompt'), { target: { value: 'Shorten the title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rewrite' }))
    expect(screen.getByText(/Runtime context is not valid JSON/i)).toBeInTheDocument()
    expect(state.rewriteCalls).toHaveLength(0)

    fireEvent.change(screen.getByLabelText('Runtime context (optional JSON)'), {
      target: { value: '{"canvas":"hero"}' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rewrite' }))
    })

    const rewriteRegion = screen.getByRole('region', { name: 'Latest rewritten prompt' })
    expect(within(rewriteRegion).getByText('Refined turn 1: Shorten the title')).toBeInTheDocument()
    expect(screen.getByText('conv_live_1')).toBeInTheDocument()

    // Record simulated downstream assistant reply with metadata.
    fireEvent.change(screen.getByLabelText('Simulated assistant reply'), {
      target: { value: 'Updated title to "Ship faster."' },
    })
    fireEvent.change(screen.getByLabelText('Assistant metadata (optional JSON)'), {
      target: { value: '{"action":"edit_text"}' },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Record assistant reply' }))
    })
    expect(await screen.findByText('Updated title to "Ship faster."')).toBeInTheDocument()

    // Send follow-up turn on same conversationId.
    fireEvent.change(screen.getByLabelText('User prompt'), { target: { value: 'Make it warmer' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rewrite' }))
    })
    expect(state.rewriteCalls).toHaveLength(2)
    expect(state.rewriteCalls[1]).toMatchObject({ conversationId: 'conv_live_1', prompt: 'Make it warmer' })
    expect(await violations()).toEqual([])

    // Reset history keeps conversation ID and clears messages.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset history' }))
    })
    expect(state.deleteConversationCalls).toContain('conv_live_1:reset')
    expect(screen.getByText(/This conversation has no messages yet/i)).toBeInTheDocument()

    // Delete profile shows inline confirmation warning about pinned API keys.
    fireEvent.click(screen.getByRole('tab', { name: 'Profiles' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByText(/revoke any API keys pinned to it/i)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
    })
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'App Prompt Refiner' })).not.toBeInTheDocument()
    })
  })

  it('automatically refreshes an expired session once on 401', async () => {
    window.sessionStorage.setItem(
      'promtier:dev-session',
      JSON.stringify({
        accessToken: 'tok_stale',
        refreshToken: 'ref_valid',
        user: { id: 'usr_1', email: 'dev@example.com' },
      }),
    )

    const state: MockBackendState = {
      profiles: [
        {
          id: 'prof_existing',
          name: 'Existing Profile',
          description: '',
          guideline: 'Be clear.',
          outputMode: 'instruction',
          languageMode: 'preserve',
          defaultTier: 'balanced',
          maxContextTokens: 128000,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      keys: [],
      conversations: [],
      rewriteCalls: [],
      appendCalls: [],
      deleteConversationCalls: [],
      refreshCalls: 0,
      expireFirstProfilesRequest: true,
    }
    vi.stubGlobal('fetch', createMockFetch(state))

    renderConsole()

    expect(await screen.findByRole('heading', { name: 'Existing Profile' })).toBeInTheDocument()
    expect(state.refreshCalls).toBe(1)
  })
})

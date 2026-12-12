import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, generatePrompt, health } from './client.ts'

// vi.stubGlobal swaps the real fetch for a fake one, so these tests never touch the network.
// Each test decides what the "server" answers. vi.unstubAllGlobals puts the real fetch back.

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('returns the parsed body on success and sends JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ prompt: 'Hi' }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(generatePrompt({ mode: 'text', text: 'x' })).resolves.toEqual({ prompt: 'Hi' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/generate')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ mode: 'text', text: 'x' })
  })

  it("turns the backend's error shape into an ApiError", async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ error: { code: 'validation', message: 'text mode needs `text`' } }, 422)),
    )

    const error = await generatePrompt({ mode: 'text' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'validation', message: 'text mode needs `text`', status: 422 })
  })

  it('uses code "unknown" when an error response is not our shape', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })))

    await expect(health()).rejects.toMatchObject({ code: 'unknown', status: 502 })
  })

  it('rejects a successful response that is not JSON instead of returning null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<!doctype html><html></html>', { status: 200 })))

    const error = await generatePrompt({ mode: 'text', text: 'x' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'unknown', status: 200 })
  })

  it('uses code "network" when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const error = await health().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'network', status: 0 })
  })
})

import { useRef, useState } from 'react'
import type { GenerateRequest } from '../types.ts'
import { generatePrompt } from '../api/client.ts'
import { describeError, type DescribedError } from '../content/errors.ts'

// The /generate call behind the prompt panel, shared by every mode.
//
// Only the latest request counts. A slow free model can take 20+ seconds, and meanwhile the user
// can switch to another mode and generate from there. Without the guard, whichever reply arrived
// last would win (possibly the older one), and the first reply to land would hide the loading
// state while the newer request was still running.

export interface GenerateCallbacks {
  onSuccess?: (request: GenerateRequest, prompt: string) => void
  onError?: (failure: DescribedError) => void
}

export function useGenerate({ onSuccess, onError }: GenerateCallbacks = {}) {
  const [prompt, setPrompt] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // The last failure (friendly copy from content/errors.ts), or null.
  const [failure, setFailure] = useState<DescribedError | null>(null)
  // The request behind the prompt on screen, so Regenerate can send it again. null when the
  // prompt came from somewhere else (the Recent list keeps only a snippet of its input).
  const [lastRequest, setLastRequest] = useState<GenerateRequest | null>(null)
  // Whether the prompt on screen is fresh from the AI (revealed gradually) or reopened.
  const [fresh, setFresh] = useState(false)
  // Bumped by every submit; a reply only lands if its number is still the latest.
  const latest = useRef(0)

  // Resolves to true when this request's prompt is on screen. A superseded request resolves to
  // false without touching the panel.
  async function submit(request: GenerateRequest): Promise<boolean> {
    const id = ++latest.current
    setLoading(true)
    setFailure(null)
    setPrompt(null)
    setLastRequest(request)
    try {
      const res = await generatePrompt(request)
      if (id !== latest.current) return false
      setPrompt(res.prompt)
      setFresh(true)
      onSuccess?.(request, res.prompt)
      return true
    } catch (e) {
      if (id !== latest.current) return false
      const described = describeError(e)
      setFailure(described)
      onError?.(described)
      return false
    } finally {
      if (id === latest.current) setLoading(false)
    }
  }

  // Show a prompt that didn't come from a request (e.g. reopened from the Recent list).
  function show(text: string) {
    setPrompt(text)
    setFresh(false)
    setFailure(null)
    setLastRequest(null)
  }

  // Clear the panel ("Start over").
  function reset() {
    setPrompt(null)
    setFailure(null)
    setLastRequest(null)
  }

  function clearFailure() {
    setFailure(null)
  }

  return { prompt, loading, failure, lastRequest, fresh, submit, show, reset, clearFailure }
}

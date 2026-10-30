import { useState } from 'react'
import type { GenerateRequest } from './types.ts'
import type { Example } from './content/examples.ts'
import { ApiError, generatePrompt } from './api/client.ts'
import { useModeParam } from './hooks/useModeParam.ts'
import { clearDraft } from './hooks/useDraft.ts'
import { useRecentPrompts, type RecentPrompt } from './hooks/useRecentPrompts.ts'
import { useToast } from './components/toast/useToast.ts'
import Header from './components/Header.tsx'
import Footer from './components/Footer.tsx'
import HowItWorks from './components/HowItWorks.tsx'
import Examples from './components/Examples.tsx'
import ModePicker, { MODE_ID_PREFIX } from './components/ModePicker.tsx'
import ResultView from './components/ResultView.tsx'
import RecentPrompts from './components/RecentPrompts.tsx'
import TextMode from './modes/TextMode.tsx'
import McqMode from './modes/McqMode.tsx'
import NativeLanguageMode from './modes/NativeLanguageMode.tsx'
import HybridMode from './modes/HybridMode.tsx'

// Stacked layout (phones, small tablets): the prompt panel sits below the form.
const STACKED = '(max-width: 1023px)'

function scrollToId(id: string) {
  // index.css turns on smooth scrolling (unless the user prefers reduced motion).
  document.getElementById(id)?.scrollIntoView({ block: 'start' })
}

// What the user typed, for the Recent list: the text, or the goal in MCQ mode.
function inputOf(request: GenerateRequest): string {
  return request.text ?? request.goal ?? ''
}

export default function App() {
  // Like useState, but the mode also lives in the URL as ?mode=... (see hooks/useModeParam.ts).
  const [mode, setMode] = useModeParam()
  const toast = useToast()
  const recent = useRecentPrompts()
  const [prompt, setPrompt] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The request behind the prompt on screen, so Regenerate can send it again. null when the
  // prompt came from the Recent list (only a snippet of its input is kept).
  const [lastRequest, setLastRequest] = useState<GenerateRequest | null>(null)
  // Bumped on "Start over" or an example click to reset (remount) the mode's form.
  const [formKey, setFormKey] = useState(0)
  // Text an example card wants in the Free text box ('' = restore the saved draft instead).
  const [draft, setDraft] = useState('')

  async function handleSubmit(request: GenerateRequest) {
    setLoading(true)
    setError(null)
    setPrompt(null)
    setLastRequest(request)
    // On stacked layouts, bring the panel into view so the loading skeleton is seen.
    if (window.matchMedia(STACKED).matches) scrollToId('prompt')
    try {
      const res = await generatePrompt(request)
      setPrompt(res.prompt)
      recent.add({ mode: request.mode, input: inputOf(request), prompt: res.prompt })
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'Something went wrong.'
      // Both: the inline error stays next to the input, the toast makes sure it's noticed.
      setError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }

  function regenerate() {
    if (lastRequest && !loading) handleSubmit(lastRequest)
  }

  function startOver() {
    setPrompt(null)
    setError(null)
    setLastRequest(null)
    setDraft('')
    clearDraft()
    setFormKey((k) => k + 1)
    window.scrollTo({ top: 0 })
  }

  function pickExample(example: Example) {
    setMode(example.mode)
    setError(null)
    // Only Free text is built so far, so only it takes the prefill (see content/examples.ts).
    setDraft(example.mode === 'text' ? (example.prefill ?? '') : '')
    setFormKey((k) => k + 1)
    scrollToId('modes')
  }

  function openRecent(item: RecentPrompt) {
    setPrompt(item.prompt)
    setError(null)
    setLastRequest(null)
    scrollToId('prompt')
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-14 px-4 py-8 sm:gap-20 sm:px-6 sm:py-12">
        <div className="flex flex-col gap-6 sm:gap-8">
          <div className="flex flex-col gap-2">
            <h1 className="text-[30px] leading-9 sm:text-[44px] sm:leading-[50px]">What do you want the AI to do?</h1>
            <p className="max-w-2xl text-fg-muted">
              Tell Promtier what you want, your way, and get back a clear, well-structured English prompt for any AI
              model.
            </p>
          </div>

          {/* Phones: form, prompt, Recent, stacked in that order. From lg: form and Recent on the
              left, the prompt panel on the right spanning both rows. */}
          <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr] lg:items-start">
            <div id="modes" className="flex min-w-0 flex-col gap-4">
              <ModePicker mode={mode} onChange={setMode} />
              <div role="tabpanel" id={`${MODE_ID_PREFIX}-panel`} aria-labelledby={`${MODE_ID_PREFIX}-tab-${mode}`}>
                {mode === 'text' && (
                  <TextMode key={formKey} initialText={draft} onSubmit={handleSubmit} loading={loading} error={error} />
                )}
                {mode === 'mcq' && <McqMode />}
                {mode === 'native' && <NativeLanguageMode />}
                {mode === 'hybrid' && <HybridMode />}
              </div>
            </div>

            <div className="min-w-0 lg:sticky lg:top-20 lg:row-span-2">
              <ResultView
                prompt={prompt}
                loading={loading}
                onStartOver={startOver}
                onRegenerate={lastRequest ? regenerate : undefined}
              />
            </div>

            {recent.items.length > 0 && (
              <div className="min-w-0 lg:col-start-1">
                <RecentPrompts items={recent.items} onOpen={openRecent} onClear={recent.clear} />
              </div>
            )}
          </div>
        </div>

        <HowItWorks />
        <Examples onPick={pickExample} />
      </main>

      <Footer />
    </div>
  )
}

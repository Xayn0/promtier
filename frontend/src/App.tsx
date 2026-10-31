import { useState } from 'react'
import type { GenerateRequest, Mode } from './types.ts'
import type { Example } from './content/examples.ts'
import { generatePrompt } from './api/client.ts'
import { describeError, type DescribedError } from './content/errors.ts'
import { useModeParam } from './hooks/useModeParam.ts'
import { DEFAULT_LANGUAGE } from './content/languages.ts'
import { clearDraft, hybridDraftKey, MCQ_GOAL_DRAFT_KEY, nativeDraftKey, TEXT_DRAFT_KEY } from './hooks/useDraft.ts'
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

// The saved-draft key of each mode that has one ("Start over" clears it).
const DRAFT_KEYS: Partial<Record<Mode, string[]>> = {
  text: [TEXT_DRAFT_KEY],
  mcq: [MCQ_GOAL_DRAFT_KEY],
  native: [nativeDraftKey(DEFAULT_LANGUAGE)],
  hybrid: [hybridDraftKey('en'), hybridDraftKey(DEFAULT_LANGUAGE)],
}

// What the user typed, for the Recent list: the text (English, in native mode), or the MCQ goal.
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
  // The last /generate failure (friendly copy from content/errors.ts). Its message is also shown
  // next to the input, and the prompt panel offers Try again when it can help.
  const [failure, setFailure] = useState<DescribedError | null>(null)
  const error = failure?.message ?? null
  // The request behind the prompt on screen, so Regenerate can send it again. null when the
  // prompt came from the Recent list (only a snippet of its input is kept).
  const [lastRequest, setLastRequest] = useState<GenerateRequest | null>(null)
  // Whether the prompt on screen is fresh from the AI (shown streaming in) or reopened (shown at once).
  const [fresh, setFresh] = useState(false)
  // Bumped on "Start over" or an example click to reset (remount) the mode's form.
  const [formKey, setFormKey] = useState(0)
  // Text an example card wants in a mode's input. Used once: switching tabs drops it, so coming
  // back restores the saved draft (with the user's edits) instead of the example again.
  const [prefill, setPrefill] = useState<{ mode: Mode; text: string } | null>(null)
  const initialText = prefill?.mode === mode ? prefill.text : ''

  function changeMode(next: Mode) {
    setPrefill(null)
    setMode(next)
  }

  // Resolves to true when the prompt is on screen, so a multi-step mode knows how it went.
  async function handleSubmit(request: GenerateRequest): Promise<boolean> {
    setLoading(true)
    setFailure(null)
    setPrompt(null)
    setLastRequest(request)
    // On stacked layouts, bring the panel into view so the loading skeleton is seen.
    if (window.matchMedia(STACKED).matches) scrollToId('prompt')
    try {
      const res = await generatePrompt(request)
      setPrompt(res.prompt)
      setFresh(true)
      recent.add({ mode: request.mode, input: inputOf(request), prompt: res.prompt })
      return true
    } catch (e) {
      const described = describeError(e)
      // Both: the inline error stays next to the input, the toast makes sure it's noticed.
      setFailure(described)
      toast.error(`${described.title}. ${described.message}`)
      return false
    } finally {
      setLoading(false)
    }
  }

  function regenerate() {
    if (lastRequest && !loading) handleSubmit(lastRequest)
  }

  function startOver() {
    setPrompt(null)
    setFailure(null)
    setLastRequest(null)
    setPrefill(null)
    DRAFT_KEYS[mode]?.forEach(clearDraft)
    setFormKey((k) => k + 1)
    window.scrollTo({ top: 0 })
  }

  function pickExample(example: Example) {
    setMode(example.mode)
    setFailure(null)
    // Each mode takes the example's text: the input, or the goal for Multiple choice.
    setPrefill(example.prefill ? { mode: example.mode, text: example.prefill } : null)
    setFormKey((k) => k + 1)
    scrollToId('modes')
  }

  function openRecent(item: RecentPrompt) {
    setPrompt(item.prompt)
    setFresh(false)
    setFailure(null)
    setLastRequest(null)
    scrollToId('prompt')
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {/* A skip link: the first thing Tab reaches. It's invisible until focused, then jumps
          keyboard and screen-reader users past the header straight to the content. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-on-accent"
      >
        Skip to main content
      </a>
      <Header />

      {/* tabIndex={-1} lets the skip link move focus here (main isn't focusable otherwise). */}
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-14 px-4 py-8 focus:outline-none sm:gap-20 sm:px-6 sm:py-12"
      >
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
              <ModePicker mode={mode} onChange={changeMode} />
              <div role="tabpanel" id={`${MODE_ID_PREFIX}-panel`} aria-labelledby={`${MODE_ID_PREFIX}-tab-${mode}`}>
                {mode === 'text' && (
                  <TextMode
                    key={formKey}
                    initialText={initialText}
                    onSubmit={handleSubmit}
                    loading={loading}
                    error={error}
                  />
                )}
                {mode === 'mcq' && (
                  <McqMode key={formKey} initialText={initialText} onSubmit={handleSubmit} error={error} />
                )}
                {mode === 'native' && (
                  <NativeLanguageMode
                    key={formKey}
                    initialText={initialText}
                    onSubmit={handleSubmit}
                    loading={loading}
                    error={error}
                  />
                )}
                {mode === 'hybrid' && (
                  <HybridMode key={formKey} initialText={initialText} onSubmit={handleSubmit} error={error} />
                )}
              </div>
            </div>

            <div className="min-w-0 lg:sticky lg:top-20 lg:row-span-2">
              <ResultView
                prompt={prompt}
                loading={loading}
                onStartOver={startOver}
                onRegenerate={lastRequest ? regenerate : undefined}
                failure={failure}
                onRetry={failure?.retry && lastRequest ? regenerate : undefined}
                reveal={fresh}
              />
            </div>

            <div className="min-w-0 lg:col-start-1">
              <RecentPrompts items={recent.items} onOpen={openRecent} onClear={recent.clear} />
            </div>
          </div>
        </div>

        <HowItWorks />
        <Examples onPick={pickExample} />
      </main>

      <Footer />
    </div>
  )
}

import { useState } from 'react'
import type { GenerateRequest, Mode } from './types.ts'
import { ApiError, generatePrompt } from './api/client.ts'
import ModePicker, { MODE_ID_PREFIX } from './components/ModePicker.tsx'
import ResultView from './components/ResultView.tsx'
import Badge from './components/ui/Badge.tsx'
import TextMode from './modes/TextMode.tsx'
import McqMode from './modes/McqMode.tsx'
import NativeLanguageMode from './modes/NativeLanguageMode.tsx'
import HybridMode from './modes/HybridMode.tsx'

export default function App() {
  const [mode, setMode] = useState<Mode>('text')
  const [prompt, setPrompt] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Bumped on "Start over" to reset the mode's form.
  const [formKey, setFormKey] = useState(0)

  async function handleSubmit(request: GenerateRequest) {
    setLoading(true)
    setError(null)
    setPrompt(null)
    try {
      const res = await generatePrompt(request)
      setPrompt(res.prompt)
      // On stacked (mobile) layouts the panel is below the form: bring it into view.
      if (window.matchMedia('(max-width: 1023px)').matches) {
        document.getElementById('prompt')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  function startOver() {
    setPrompt(null)
    setError(null)
    setFormKey((k) => k + 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-header">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="/" className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-sm bg-accent font-serif text-base font-bold text-on-accent"
            >
              P
            </span>
            <span className="font-serif text-xl font-semibold tracking-tight">Promtier</span>
            <Badge>Beta</Badge>
          </a>
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Main">
            <a href="#modes" className="rounded-sm px-3 py-2 text-sm text-fg-muted hover:text-fg">
              Modes
            </a>
            <a href="#prompt" className="rounded-sm px-3 py-2 text-sm text-fg-muted hover:text-fg">
              Your prompt
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:gap-8 sm:px-6 sm:py-12">
        <div className="flex flex-col gap-2">
          <h1 className="text-[30px] leading-9 sm:text-[44px] sm:leading-[50px]">What do you want the AI to do?</h1>
          <p className="max-w-2xl text-fg-muted">
            Tell Promtier what you want, your way, and get back a clear, well-structured English prompt for any AI
            model.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr] lg:items-start">
          <div id="modes" className="flex min-w-0 flex-col gap-4">
            <ModePicker mode={mode} onChange={setMode} />
            <div role="tabpanel" id={`${MODE_ID_PREFIX}-panel`} aria-labelledby={`${MODE_ID_PREFIX}-tab-${mode}`}>
              {mode === 'text' && <TextMode key={formKey} onSubmit={handleSubmit} loading={loading} error={error} />}
              {mode === 'mcq' && <McqMode />}
              {mode === 'native' && <NativeLanguageMode />}
              {mode === 'hybrid' && <HybridMode />}
            </div>
          </div>

          <div className="min-w-0 lg:sticky lg:top-20">
            <ResultView prompt={prompt} loading={loading} onStartOver={startOver} />
          </div>
        </div>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto w-full max-w-6xl px-4 py-5 text-xs text-fg-subtle sm:px-6">
          Promtier writes your prompt in English, the language AI models understand best.
        </div>
      </footer>
    </div>
  )
}

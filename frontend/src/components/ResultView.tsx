import { useEffect, useState } from 'react'
import Button from './ui/Button.tsx'

interface ResultViewProps {
  prompt: string | null
  loading: boolean
  onStartOver: () => void
}

// The paper panel: the generated prompt, or an empty state until there is one.
export default function ResultView({ prompt, loading, onStartOver }: ResultViewProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])

  async function copy() {
    if (!prompt) return
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
    } catch {
      // Clipboard can be blocked (e.g. plain http on a phone); the text is still selectable.
    }
  }

  return (
    <section
      id="prompt"
      aria-live="polite"
      aria-busy={loading}
      className="flex min-h-64 flex-col rounded-lg border border-paper-line bg-paper p-4 text-ink sm:p-6"
    >
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[21px] leading-7 text-ink">Your prompt</h2>
        {prompt && !loading && (
          <span className="text-xs text-ink-muted">{prompt.split(/\s+/).filter(Boolean).length} words</span>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col gap-2">
          <span className="sr-only">Generating your prompt</span>
          <div className="h-3 w-11/12 animate-pulse rounded-sm bg-paper-line" />
          <div className="h-3 w-9/12 animate-pulse rounded-sm bg-paper-line" />
          <div className="h-3 w-10/12 animate-pulse rounded-sm bg-paper-line" />
        </div>
      ) : prompt ? (
        <pre className="font-mono text-[13px] leading-[22px] break-words whitespace-pre-wrap">{prompt}</pre>
      ) : (
        <p className="flex flex-1 items-center justify-center py-10 text-center text-sm text-ink-muted">
          Your prompt will appear here.
        </p>
      )}

      {prompt && !loading && (
        <div className="mt-auto flex flex-col gap-2 border-t border-paper-line pt-4 sm:flex-row sm:justify-end">
          <Button variant="paper-secondary" onClick={onStartOver}>
            Start over
          </Button>
          <Button variant="ink" onClick={copy}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      )}
    </section>
  )
}

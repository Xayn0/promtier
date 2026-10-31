import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { countWords } from '../lib/text.ts'
import { HOW_IT_WORKS_STEPS } from '../content/howItWorks.ts'
import type { DescribedError } from '../content/errors.ts'
import { chunkEnds, useStreamReveal } from '../hooks/useStreamReveal.ts'
import { useToast } from './toast/useToast.ts'
import Button from './ui/Button.tsx'
import Skeleton from './ui/Skeleton.tsx'

// Placeholder line widths while generating: a short "heading", a paragraph, another heading...
// so the skeleton looks roughly like the prompt that's coming.
const SKELETON_LINES = ['w-5/12', 'w-11/12', 'w-10/12', 'w-8/12', 'mt-3 w-4/12', 'w-11/12', 'w-9/12']

interface ResultViewProps {
  prompt: string | null
  loading: boolean
  onStartOver: () => void
  // Re-runs the last request. Left out when there's nothing to re-run (e.g. a prompt opened
  // from the Recent list), which hides the button.
  onRegenerate?: () => void
  // The last generate failure, shown in the panel instead of the empty state, with Try again
  // when it can help (onRetry is left out when it can't, e.g. no AI key on the server).
  failure?: DescribedError | null
  onRetry?: () => void
  // Reveal the prompt as if it were streaming in (a freshly generated one); false shows it at
  // once (opened from Recent).
  reveal?: boolean
}

// Fade masks for the scroll body: only on the edge(s) that have more text beyond them.
const FADE = '24px'
function fadeMask(above: boolean, below: boolean): string | undefined {
  if (!above && !below) return undefined
  const top = above ? `transparent 0, #000 ${FADE}` : '#000 0'
  const bottom = below ? `#000 calc(100% - ${FADE}), transparent 100%` : '#000 100%'
  return `linear-gradient(to bottom, ${top}, ${bottom})`
}

// The paper panel: a fixed header, a body that scrolls on its own when the prompt is long,
// and a fixed footer so Copy is always in reach.
export default function ResultView({
  prompt,
  loading,
  onStartOver,
  onRegenerate,
  failure,
  onRetry,
  reveal = false,
}: ResultViewProps) {
  const toast = useToast()
  const bodyRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ above: false, below: false })
  const text = prompt && !loading ? prompt : ''
  const streaming = useStreamReveal(text, reveal)
  // Follow the text as it appears only while the reader is at the bottom of the panel; once they
  // scroll up to read, it stays where they put it.
  const followRef = useRef(true)

  function updateEdges() {
    const el = bodyRef.current
    if (!el) return setEdges({ above: false, below: false })
    const above = el.scrollTop > 1
    const below = el.scrollTop + el.clientHeight < el.scrollHeight - 1
    setEdges((prev) => (prev.above === above && prev.below === below ? prev : { above, below }))
  }

  function onScroll() {
    const el = bodyRef.current
    if (el) followRef.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8
    updateEdges()
  }

  // New prompt: back to the top, and re-measure.
  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    followRef.current = true
    updateEdges()
  }, [prompt, loading])

  // While the prompt is being revealed, keep its newest line in view (if the reader is following).
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el || streaming.done) return
    if (followRef.current) el.scrollTop = el.scrollHeight
    updateEdges()
  }, [streaming.shown, streaming.done])

  // Esc shows the whole prompt at once; so does clicking or starting a selection in it.
  function onBodyKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' && !streaming.done) streaming.finish()
  }

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const observer = new ResizeObserver(updateEdges)
    observer.observe(el)
    return () => observer.disconnect()
  }, [prompt, loading])

  async function copy() {
    if (!prompt) return
    try {
      await navigator.clipboard.writeText(prompt)
      toast.success('Copied to clipboard')
    } catch {
      // Clipboard can be blocked (e.g. plain http on a phone); the text is still selectable.
      toast.error("Couldn't copy. Select the text and copy it yourself.")
    }
  }

  const mask = fadeMask(edges.above, edges.below)
  const showPrompt = prompt && !loading

  return (
    <section
      id="prompt"
      aria-live="polite"
      // aria-busy: screen readers wait until it's false, then read the finished prompt once
      // instead of every word as it appears.
      aria-busy={loading || !streaming.done}
      className="flex max-h-[60dvh] min-h-[240px] flex-col rounded-lg border border-paper-line bg-paper text-ink lg:max-h-[min(calc(100dvh-7rem),640px)]"
    >
      <div className="flex shrink-0 items-baseline justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-6">
        <h2 className="text-[21px] leading-7 text-ink">Your prompt</h2>
        {showPrompt && (
          <span className="text-xs text-ink-muted">
            {countWords(prompt)} words · {prompt.length} characters
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col gap-2.5 px-4 pt-1 pb-6 sm:px-6">
          <span className="sr-only">Generating your prompt</span>
          {SKELETON_LINES.map((width, i) => (
            <Skeleton key={i} tone="paper" className={width} />
          ))}
        </div>
      ) : showPrompt ? (
        <div
          ref={bodyRef}
          onScroll={onScroll}
          onMouseDown={streaming.done ? undefined : streaming.finish}
          onKeyDown={onBodyKeyDown}
          tabIndex={0}
          role="region"
          aria-label="Generated prompt"
          style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
          className="scroll-paper mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-sm pe-2 ps-3 select-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:mx-3"
        >
          <pre className="py-1 font-mono text-[13px] leading-[1.7] break-words whitespace-pre-wrap selection:bg-paper-line-strong/60 selection:text-ink">
            {streaming.done ? (
              prompt
            ) : (
              <RevealingText text={prompt} shown={streaming.shown} settled={streaming.settled} />
            )}
          </pre>
        </div>
      ) : failure ? (
        // The error state: what went wrong in plain words (content/errors.ts), and Try again.
        <div role="alert" className="flex flex-1 flex-col items-start gap-3 px-4 pb-6 sm:px-6">
          <p className="font-medium text-ink">{failure.title}</p>
          <p className="text-sm text-ink-muted">{failure.message}</p>
          {onRetry && (
            <Button variant="ink" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      ) : (
        // The empty state: what to do to get a prompt here (the How it works step titles).
        <div className="flex flex-1 flex-col justify-center gap-3 px-4 pb-6 sm:px-6">
          <p className="text-sm text-ink-muted">Your prompt will appear here, ready to copy into any AI.</p>
          <ol className="flex flex-col gap-1.5 text-sm text-ink">
            {HOW_IT_WORKS_STEPS.slice(0, 3).map((step, i) => (
              <li key={step.title} className="flex gap-2">
                <span aria-hidden="true" className="text-ink-muted">
                  {i + 1}.
                </span>
                {step.title}
              </li>
            ))}
          </ol>
        </div>
      )}

      {showPrompt && (
        // Phones: Copy on its own full-width row first (the main action), the other two below it.
        // From sm up: one row, right-aligned, in reading order.
        <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-paper-line px-4 py-3 sm:flex sm:justify-end sm:px-6 sm:py-4">
          <Button variant="paper-secondary" onClick={onStartOver} className={onRegenerate ? '' : 'col-span-2'}>
            Start over
          </Button>
          {onRegenerate && (
            <Button variant="paper-secondary" onClick={onRegenerate}>
              Regenerate
            </Button>
          )}
          <Button variant="ink" onClick={copy} className="order-first col-span-2 sm:order-none">
            Copy
          </Button>
        </div>
      )}
    </section>
  )
}

// The prompt mid-reveal: the settled part as one plain text node, then the chunks that are still
// fading in as small spans (only the last ~0.3 s worth, so a handful of elements at most).
function RevealingText({ text, shown, settled }: { text: string; shown: number; settled: number }) {
  const fading = text.slice(settled, shown)
  const ends = chunkEnds(fading)
  return (
    <>
      {text.slice(0, settled)}
      {ends.map((end, i) => {
        const start = i ? ends[i - 1] : 0
        // The key is where the chunk starts in the whole prompt, so a chunk keeps its span (and its
        // fade) from frame to frame.
        return (
          <span key={settled + start} className="reveal-chunk">
            {fading.slice(start, end)}
          </span>
        )
      })}
    </>
  )
}

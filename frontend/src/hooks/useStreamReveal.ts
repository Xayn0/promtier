import { useCallback, useEffect, useState } from 'react'

// Reveals a finished prompt bit by bit, so it appears the way ChatGPT and Claude stream their
// answers: words fading in and lines forming, top to bottom. The whole prompt has already
// arrived; this only changes how it's shown (the user asked for that, knowing it's simulated).
//
// The text is cut into chunks of one word plus the spaces or line breaks after it, so Markdown
// and line breaks stay exactly as they are. Over a short, bounded time more and more chunks are
// shown. ResultView keeps everything that's already settled as ONE plain text node and wraps only
// the chunks that appeared in the last FADE_MS in small spans that fade in. So the page only ever
// holds a handful of extra elements, however long the prompt: cheap for the browser to lay out.

export const FADE_MS = 280
const MIN_MS = 700
const MAX_MS = 2000
const MS_PER_CHUNK = 6

const CHUNK = /\S+\s*|\s+/g

// Where each chunk ends: [5, 9, 15, ...] for "Role: You are..." (the text up to there is shown).
export function chunkEnds(text: string): number[] {
  return Array.from(text.matchAll(CHUNK), (m) => (m.index ?? 0) + m[0].length)
}

// Short prompts take about 0.7 s, long ones at most 2 s, so a long prompt never keeps you waiting.
export function revealDuration(chunks: number): number {
  return Math.min(MAX_MS, Math.max(MIN_MS, chunks * MS_PER_CHUNK))
}

// Ease-out: fast at the start (something shows immediately), gentle at the end.
function easeOut(t: number): number {
  return 1 - (1 - t) ** 2
}

// How many chunks are visible `elapsed` ms into the reveal.
function chunksAt(elapsed: number, total: number, duration: number): number {
  if (elapsed <= 0) return 0
  return Math.min(total, Math.ceil(easeOut(Math.min(1, elapsed / duration)) * total))
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface Reveal {
  shown: number // characters visible
  settled: number // characters that finished fading in (the plain text node)
  done: boolean
  finish: () => void // show everything now (a click, a selection, Esc)
}

interface State {
  text: string
  shown: number
  settled: number
}

export function useStreamReveal(text: string, play: boolean): Reveal {
  const animate = play && text.length > 0 && !prefersReducedMotion()
  const [state, setState] = useState<State>({ text: '', shown: 0, settled: 0 })

  // Until the animation has started for this text, show nothing (if animating) or everything.
  const current =
    state.text === text
      ? state
      : animate
        ? { text, shown: 0, settled: 0 }
        : { text, shown: text.length, settled: text.length }

  useEffect(() => {
    if (!animate) return
    const ends = chunkEnds(text)
    const duration = revealDuration(ends.length)
    const at = (count: number) => (count > 0 ? ends[count - 1] : 0)
    let start: number | null = null
    let frame = 0

    // requestAnimationFrame runs a function right before the browser paints the next frame
    // (about 60 times a second), and pauses in background tabs. Driving the reveal from the
    // frame's timestamp, rather than a timer, keeps it smooth and in step with the screen, and
    // the total time stays fixed even if a frame is late.
    const step = (now: number) => {
      start ??= now
      const elapsed = now - start
      const shown = at(chunksAt(elapsed, ends.length, duration))
      const settled = at(chunksAt(elapsed - FADE_MS, ends.length, duration))
      setState((prev) => {
        if (prev.text !== text) return { text, shown, settled }
        // Unchanged, or already finished early by finish(): keep it as it is.
        if ((prev.shown === shown && prev.settled === settled) || prev.settled >= text.length) return prev
        return { text, shown, settled }
      })
      if (settled < text.length) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    // A new text, or the component going away, stops this reveal.
    return () => cancelAnimationFrame(frame)
  }, [text, animate])

  const finish = useCallback(() => {
    setState({ text, shown: text.length, settled: text.length })
  }, [text])

  return { ...current, done: current.settled >= text.length, finish }
}

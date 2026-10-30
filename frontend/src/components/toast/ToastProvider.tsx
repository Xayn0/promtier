import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type Toast, type ToastApi, type ToastVariant } from './toastContext.ts'

// Small pop-up messages ("Copied", API errors). Wrap the app in <ToastProvider> once (main.tsx),
// then call useToast() anywhere below it. The plan's rules: auto-dismiss after 3 s, at most 3
// on screen (the oldest goes first), bottom-center on phones and bottom-right from sm up.

export const TOAST_DURATION_MS = 3000
export const MAX_TOASTS = 3

const VARIANTS: Record<ToastVariant, { dot: string; label: string }> = {
  success: { dot: 'bg-success', label: 'Success' },
  error: { dot: 'bg-danger', label: 'Error' },
  info: { dot: 'bg-accent', label: 'Info' },
}

export default function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  // useRef holds values that survive re-renders without causing one: the next id, and the
  // timer for each toast so it can be cancelled if the toast is closed early.
  const nextId = useRef(1)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((current) => current.filter((t) => t.id !== id))
  }, [])

  const show = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = nextId.current++
      // Keep the newest MAX_TOASTS. A dropped toast's timer firing later is harmless.
      setToasts((current) => [...current, { id, message, variant }].slice(-MAX_TOASTS))
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), TOAST_DURATION_MS),
      )
    },
    [dismiss],
  )

  // Cancel any pending timers if the provider itself goes away.
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(clearTimeout)
  }, [])

  // useMemo keeps the same object between renders, so components using useToast() don't
  // re-render every time a toast appears or disappears.
  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (message) => show(message, 'success'),
      error: (message) => show(message, 'error'),
      info: (message) => show(message, 'info'),
    }),
    [show, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* aria-live="polite" makes screen readers announce new text that appears inside this
          region, once the user is idle. The region must always be on the page (even empty)
          for that to work, so it's rendered unconditionally. */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end sm:px-6 sm:pb-6"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-md border border-line-strong bg-surface-raised py-2 pe-2 ps-4 text-sm text-fg shadow-lg shadow-black/30 motion-safe:animate-toast-in"
          >
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${VARIANTS[toast.variant].dot}`} />
            <span className="sr-only">{VARIANTS[toast.variant].label}: </span>
            <p className="flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss"
              className="flex size-8 shrink-0 items-center justify-center rounded-sm text-fg-muted hover:bg-surface hover:text-fg"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

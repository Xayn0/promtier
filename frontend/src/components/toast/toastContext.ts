import { createContext } from 'react'

// React context is a way to hand a value to every component below a provider without passing
// it down as a prop through each level. ToastProvider (near the top of the app) puts the
// functions below into ToastContext; any component deep inside calls useToast() to get them.
//
// The context lives in its own file so ToastProvider.tsx only exports a component and
// useToast.ts only exports a hook (Vite's fast refresh works best that way).

export type ToastVariant = 'success' | 'error' | 'info'

export interface Toast {
  id: number
  message: string
  variant: ToastVariant
}

export interface ToastApi {
  show: (message: string, variant?: ToastVariant) => void
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
  dismiss: (id: number) => void
}

// null = "no provider above this component". useToast turns that into a clear error.
export const ToastContext = createContext<ToastApi | null>(null)

import { useContext } from 'react'
import { ToastContext, type ToastApi } from './toastContext.ts'

// The custom hook components use: const toast = useToast(); toast.success('Copied')
// useContext reads the value from the nearest ToastProvider above the component.
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast() must be used inside <ToastProvider> (see main.tsx)')
  return api
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import ToastProvider from './components/toast/ToastProvider.tsx'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Everything inside the provider can call useToast(). */}
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
)

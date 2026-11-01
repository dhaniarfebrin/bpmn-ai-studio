// Must stay first: it configures zod before any module builds a schema (see zodConfig.ts).
import './lib/zodConfig'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/assistant.css'
import './styles/bpmn-chrome.css'
import './styles/motion.css'
import './styles/notices.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { requestPersistentStorage } from './lib/persistStorage'

void requestPersistentStorage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

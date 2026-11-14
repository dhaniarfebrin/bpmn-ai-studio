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
import { sharedTokenFromPath } from './features/cloud/sharedPath'

const root = createRoot(document.getElementById('root')!)
const sharedToken = sharedTokenFromPath(window.location.pathname)

if (sharedToken) {
  // A share link opens a read-only page: no app state, no sync, nothing written to storage.
  void import('./features/cloud/SharedViewer').then(({ SharedViewer }) =>
    root.render(
      <StrictMode>
        <ErrorBoundary>
          <SharedViewer token={sharedToken} />
        </ErrorBoundary>
      </StrictMode>,
    ),
  )
} else {
  void requestPersistentStorage()
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  )
}

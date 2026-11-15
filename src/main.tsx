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
import { Gate } from './features/cloud/Gate'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { requestPersistentStorage } from './lib/persistStorage'
import { getCloud } from './features/cloud/cloudRuntime'
import { parseRoute } from './lib/route'

const root = createRoot(document.getElementById('root')!)
const route = parseRoute(window.location.pathname)
const sharedToken = route.kind === 'shared' ? route.token : null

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
  const cloud = getCloud()
  // Cloud on: sign-in is required, so a gate picks landing, Home or the workspace. Cloud off: straight to the workspace.
  root.render(
    <StrictMode>
      <ErrorBoundary>
        {cloud ? (
          <Gate cloud={cloud}>
            <App />
          </Gate>
        ) : (
          <App />
        )}
      </ErrorBoundary>
    </StrictMode>,
  )
}

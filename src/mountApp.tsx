import { StrictMode } from 'react'
import type { Root } from 'react-dom/client'
import App from './App.tsx'
import { Gate } from './features/cloud/Gate'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { requestPersistentStorage } from './lib/persistStorage'
import { useAppStore } from './store/useAppStore'
import { getCloud } from './features/cloud/cloudRuntime'

/** Renders the app. Importing this module evaluates the store, which reads storage: with IndexedDB it must be imported after bootStorage(). */
export function mountApp(root: Root): void {
  void requestPersistentStorage()
  const cloud = getCloud()
  // Cloud on: sign-in is required, so a gate picks landing, Home or the workspace. Cloud off: straight to the workspace.
  root.render(
    <StrictMode>
      <ErrorBoundary onReset={() => useAppStore.getState().clearRichGraph()}>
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

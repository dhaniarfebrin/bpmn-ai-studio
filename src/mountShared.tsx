import { StrictMode } from 'react'
import type { Root } from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { SharedViewer } from './features/cloud/SharedViewer'

export function mountShared(root: Root, token: string): void {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <SharedViewer token={token} />
      </ErrorBoundary>
    </StrictMode>,
  )
}

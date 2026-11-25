import { createApiClient, type ApiClient } from '@/lib/cloud/apiClient';
import { createFirebaseAuth, type AuthProvider } from '@/lib/cloud/authClient';
import { getCloudConfig } from '@/lib/cloud/config';
import { useAppStore } from '@/store/useAppStore';
import { canReloadPage } from '@/lib/cloud/reloadGuard';
import { setStudioSource } from '@/lib/studio/studioFetch';
import { createSyncEngine, type SyncEngine } from '@/lib/cloud/syncEngine';
import { getTabCoordination } from '@/lib/storage/tabCoordination';

export interface CloudRuntime {
  engine: SyncEngine;
  auth: AuthProvider;
  api: ApiClient;
}

let runtime: CloudRuntime | null | undefined;

/** The one sync engine of this page, or null when the cloud feature is off (no VITE_API_URL). */
export function getCloud(): CloudRuntime | null {
  if (runtime !== undefined) return runtime;
  const config = getCloudConfig();
  if (!config) {
    runtime = null;
    return null;
  }
  // Test-only seam for the cloud e2e build (`vite build --mode e2e-cloud`): sign-in cannot use real Firebase there.
  // The mode is a build-time constant, so a production build drops this branch and the hook name with it.
  const e2eAuth = import.meta.env.MODE === 'e2e-cloud' ? (window as unknown as { __e2eCloudAuth?: AuthProvider }).__e2eCloudAuth : undefined;
  const auth = e2eAuth ?? createFirebaseAuth(config);
  const api = createApiClient(config.apiUrl, () => auth.getToken());
  setStudioSource({ apiUrl: config.apiUrl, getToken: () => auth.getToken() });
  // A pull replaced or deleted the diagram this page shows: reload to show the stored one, unless that could lose input (the banner then lets the user choose).
  const engine = createSyncEngine({ api, auth, onPageDiagramChanged: () => window.location.reload(), canReload: () => canReloadPage(useAppStore.getState().assistantBusy), coordination: getTabCoordination() });
  runtime = { engine, auth, api };
  return runtime;
}

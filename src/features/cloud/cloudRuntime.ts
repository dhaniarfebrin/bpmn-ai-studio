import { createApiClient, type ApiClient } from '@/lib/cloud/apiClient';
import { createFirebaseAuth, type AuthProvider } from '@/lib/cloud/authClient';
import { getCloudConfig } from '@/lib/cloud/config';
import { createSyncEngine, type SyncEngine } from '@/lib/cloud/syncEngine';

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
  const auth = createFirebaseAuth(config);
  const api = createApiClient(config.apiUrl, () => auth.getToken());
  // A pull replaced or deleted the diagram this page shows: reload to show the stored one.
  const engine = createSyncEngine({ api, auth, onPageDiagramChanged: () => window.location.reload() });
  runtime = { engine, auth, api };
  return runtime;
}

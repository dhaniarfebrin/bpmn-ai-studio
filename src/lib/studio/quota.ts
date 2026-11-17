import { useSyncExternalStore } from 'react';
import { getStudioSource, type StudioSource } from './studioFetch';

export interface StudioQuota {
  limit: number;
  used: number;
  remaining: number;
}

/** GET /v1/ai/quota. Numbers come from the server, never from client constants. Null when it cannot be read. */
export async function fetchStudioQuota(
  source: StudioSource,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): Promise<StudioQuota | null> {
  try {
    const token = await source.getToken();
    if (!token) return null;
    const res = await fetchFn(`${source.apiUrl}/v1/ai/quota`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<StudioQuota>;
    if (typeof data.limit !== 'number' || typeof data.used !== 'number' || typeof data.remaining !== 'number') return null;
    return { limit: data.limit, used: data.used, remaining: data.remaining };
  } catch {
    return null;
  }
}

let snapshot: StudioQuota | null = null;
const listeners = new Set<() => void>();

function publish(next: StudioQuota | null): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

/** Re-reads the counter, e.g. after a chat message finished. */
export async function refreshStudioQuota(): Promise<void> {
  const source = getStudioSource();
  if (!source) return;
  const next = await fetchStudioQuota(source);
  if (next) publish(next);
}

/** Clears the cached counter (sign-out, tests). */
export function resetStudioQuota(): void {
  publish(null);
}

/** The server counter; null until the first read. Refreshes on mount. */
export function useStudioQuota(): StudioQuota | null {
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      void refreshStudioQuota();
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
  return value;
}

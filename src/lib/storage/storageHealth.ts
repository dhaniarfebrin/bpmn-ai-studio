export type StorageHealthState = 'ok' | 'degraded' | 'failed';
export type StorageHealthReason = 'flush-error' | 'quota' | 'closed';
export interface StorageHealth {
  state: StorageHealthState;
  /** null while ok. */
  reason: StorageHealthReason | null;
  /** Consecutive failed flushes. */
  failures: number;
}

const OK: StorageHealth = { state: 'ok', reason: null, failures: 0 };

let health: StorageHealth = OK;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function getStorageHealth(): StorageHealth {
  return health;
}

export function subscribeStorageHealth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setStorageHealth(next: StorageHealth): void {
  if (next.state === health.state && next.reason === health.reason && next.failures === health.failures) return;
  health = next;
  notify();
}

export function resetStorageHealth(): void {
  setStorageHealth({ ...OK });
}

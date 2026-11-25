export type StorageChangeListener = (keys: readonly string[]) => void;

const listeners = new Set<StorageChangeListener>();

/** Keys another tab stored; the cache already holds their new values when listeners run. */
export function subscribeStorageChange(listener: StorageChangeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitStorageChange(keys: readonly string[]): void {
  if (keys.length === 0) return;
  for (const listener of listeners) listener(keys);
}

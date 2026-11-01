// ponytail: localStorage is the only adapter. When quota warnings appear, add an IndexedDB adapter behind
// this same port (async reads need a loader step at boot) and move graph/snapshot data there.
export interface StoragePort {
  get(key: string): string | null;
  /** Throws when the quota is exceeded or the store is blocked. */
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
  /** UTF-16 code units held by all keys and values: the unit browsers count the quota in. */
  estimateSize(): number;
}

// Browsers give a site about 5 Mi characters of localStorage. Used for budget checks, never to block a write.
export const STORAGE_BUDGET_CHARS = 5 * 1024 * 1024;

const localStoragePort: StoragePort = {
  get: (key) => localStorage.getItem(key),
  set: (key, value) => localStorage.setItem(key, value),
  remove: (key) => localStorage.removeItem(key),
  keys: () => {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) keys.push(key);
    }
    return keys;
  },
  estimateSize: () => {
    let total = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== null) total += key.length + (localStorage.getItem(key)?.length ?? 0);
    }
    return total;
  },
};

/** The store of this browser, or null when it is missing or blocked (private mode, sandboxed frame). */
export function getStoragePort(): StoragePort | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStoragePort;
  } catch {
    return null;
  }
}

export function storageUsage(port: StoragePort): { used: number; budget: number; fraction: number } {
  const used = port.estimateSize();
  return { used, budget: STORAGE_BUDGET_CHARS, fraction: used / STORAGE_BUDGET_CHARS };
}

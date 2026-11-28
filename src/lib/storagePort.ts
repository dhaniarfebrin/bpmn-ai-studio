// localStorage is the default adapter. src/lib/storage/boot.ts can install the IndexedDB-backed one (setStoragePort).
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

let activePort: StoragePort | null = null;

/** Boot (IndexedDB) and tests install another adapter; null goes back to localStorage. */
export function setStoragePort(port: StoragePort | null): void {
  activePort = port;
}

/** The store of this browser, or null when it is missing or blocked (private mode, sandboxed frame). */
export function getStoragePort(): StoragePort | null {
  if (activePort) return activePort;
  try {
    return typeof localStorage === 'undefined' ? null : localStoragePort;
  } catch {
    return null;
  }
}

/** True for the built-in localStorage adapter (the one getStoragePort() returns when no port is installed). */
export function isLocalStorageAdapter(port: StoragePort): boolean {
  return port === localStoragePort;
}

export function storageUsage(port: StoragePort): { used: number; budget: number; fraction: number } {
  const used = port.estimateSize();
  return { used, budget: STORAGE_BUDGET_CHARS, fraction: used / STORAGE_BUDGET_CHARS };
}

/** Budget in UTF-16 chars: half the real quota (bytes) for IndexedDB; the 5 Mi localStorage budget otherwise or when the quota is unknown. */
export async function storageBudgetChars(port: StoragePort): Promise<number> {
  if (isLocalStorageAdapter(port)) return STORAGE_BUDGET_CHARS;
  try {
    const quota = (await navigator.storage?.estimate?.())?.quota;
    if (typeof quota === 'number' && Number.isFinite(quota) && quota > 0) return Math.floor(quota / 2);
  } catch {
    // Fall back to the default budget.
  }
  return STORAGE_BUDGET_CHARS;
}

export async function storageUsageAsync(port: StoragePort): Promise<{ used: number; budget: number; fraction: number }> {
  const used = port.estimateSize();
  const budget = await storageBudgetChars(port);
  return { used, budget, fraction: used / budget };
}

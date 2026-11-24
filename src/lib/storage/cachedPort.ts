import { recordDiagnostic } from '../diagnostics';
import type { StoragePort } from '../storagePort';
import type { IdbStore } from './idbStore';
import { clearJournal, writeJournal, type JournalWrite } from './journal';
import { getStorageHealth, setStorageHealth } from './storageHealth';

export const FLUSH_DEBOUNCE_MS = 200; // proposal, unmeasured
export const FLUSH_MAX_WAIT_MS = 1000; // proposal
export const FLUSH_RETRY_BASE_MS = 500;
export const FLUSH_RETRY_MAX_MS = 30_000;
export const FLUSH_FAILED_AFTER = 3; // consecutive failures before health is 'failed'
export const BYTES_PER_CHAR = 2; // worst case of a UTF-16 string on disk
export const QUOTA_HEADROOM_BYTES = 5 * 1024 * 1024; // proposal

/** What the write-behind port adds. Kept apart from StoragePort so the 39 callers never see it. */
export interface FlushablePort {
  /** Writes everything unflushed now, after any flush already running. True when it is stored (or nothing was pending). Never rejects. */
  flush(options?: IDBTransactionOptions): Promise<boolean>;
  /** The page is going away: write the journal, start a flush, and make every later write do the same until resume(). */
  persistNow(): void;
  /** The page is visible again: back to debounced flushes. */
  resume(): void;
  /** Keys written or removed but not yet stored. */
  pendingCount(): number;
  /** Stops the timers. Reads and writes still work on the cache; flush() still works when called. */
  dispose(): void;
}
export type CachedPort = StoragePort & FlushablePort;

export interface CachedPortOptions {
  /** Hydrated contents. The port owns this Map after the call (it is not copied). */
  initial?: Map<string, string>;
  /** Keys of `initial` that are not in the store yet (journal replay). */
  initialDirty?: Iterable<string>;
  /** Default: () => navigator.storage?.estimate?.() ?? Promise.resolve(undefined) */
  estimate?: () => Promise<StorageEstimate | undefined>;
}

export function quotaExceededError(): DOMException {
  return new DOMException('Quota exceeded', 'QuotaExceededError');
}

export function isQuotaError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'QuotaExceededError';
}

const defaultEstimate = (): Promise<StorageEstimate | undefined> =>
  navigator.storage?.estimate?.() ?? Promise.resolve(undefined);

export function createCachedPort(store: IdbStore, options: CachedPortOptions = {}): CachedPort {
  const cache = options.initial ?? new Map<string, string>();
  const dirty = new Set<string>(options.initialDirty);
  const estimate = options.estimate ?? defaultEstimate;
  let size = 0;
  for (const [key, value] of cache) size += key.length + value.length;
  let chain: Promise<boolean> = Promise.resolve(true);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstDirtyAt: number | null = null;
  let failures = 0;
  let quotaBlocked = false;
  let urgent = false;
  let disposed = false;
  let quota: { usage: number; quota: number } | null = null;

  const pendingChars = (): number => {
    let chars = 0;
    for (const key of dirty) {
      const value = cache.get(key);
      if (value !== undefined) chars += key.length + value.length;
    }
    return chars;
  };

  const pendingWrites = (): JournalWrite[] => [...dirty].map((key): JournalWrite => [key, cache.get(key) ?? null]);

  const refreshQuota = async (): Promise<void> => {
    let result: StorageEstimate | undefined;
    try {
      result = await estimate();
    } catch {
      result = undefined;
    }
    quota =
      typeof result?.usage === 'number' && typeof result.quota === 'number'
        ? { usage: result.usage, quota: result.quota }
        : null;
  };

  const arm = (delay: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, Math.max(0, delay));
  };

  const schedule = (): void => {
    if (disposed || failures > 0) return; // after a failure the retry timer owns the next attempt
    const now = Date.now();
    if (firstDirtyAt === null) firstDirtyAt = now;
    arm(Math.min(now + FLUSH_DEBOUNCE_MS, firstDirtyAt + FLUSH_MAX_WAIT_MS) - now);
  };

  const onFailure = (error: unknown): boolean => {
    failures += 1;
    quotaBlocked = isQuotaError(error);
    const state = quotaBlocked || failures >= FLUSH_FAILED_AFTER ? 'failed' : 'degraded';
    const before = getStorageHealth().state;
    setStorageHealth({ state, reason: quotaBlocked ? 'quota' : 'flush-error', failures });
    if (before !== state) recordDiagnostic(state === 'failed' ? 'error' : 'warn', 'Storage flush failed', String(error));
    writeJournal(pendingWrites());
    if (!disposed) arm(Math.min(FLUSH_RETRY_MAX_MS, FLUSH_RETRY_BASE_MS * 2 ** (failures - 1)));
    return false;
  };

  const persistNow = (): void => {
    urgent = true;
    if (dirty.size > 0) {
      writeJournal(pendingWrites());
      void flush();
    }
  };

  const afterWrite = (): void => {
    if (urgent) persistNow();
    else schedule();
  };

  const runOnce = async (flushOptions?: IDBTransactionOptions): Promise<boolean> => {
    if (dirty.size === 0) return true;
    const batch = [...dirty].map((key) => [key, cache.get(key)] as const); // undefined = delete
    firstDirtyAt = null; // writes during this flush start a new window
    try {
      await store.writeBatch(
        batch.flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const])),
        batch.flatMap(([key, value]) => (value === undefined ? [key] : [])),
        flushOptions,
      );
    } catch (error) {
      return onFailure(error);
    }
    for (const [key, value] of batch) if (cache.get(key) === value) dirty.delete(key); // changed meanwhile: stays dirty
    const wasOk = getStorageHealth().state === 'ok';
    failures = 0;
    quotaBlocked = false;
    clearJournal();
    setStorageHealth({ state: 'ok', reason: null, failures: 0 });
    if (!wasOk) recordDiagnostic('info', 'Storage is saving again');
    void refreshQuota();
    // The commit just cleared the journal: writes left over must get theirs back, also after dispose() (leaving the page).
    if (dirty.size > 0) {
      if (urgent) persistNow();
      else if (!disposed) schedule();
    }
    return true;
  };

  const flush = (flushOptions?: IDBTransactionOptions): Promise<boolean> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    chain = chain.then(() => runOnce(flushOptions)); // serialized: never two writeBatch calls at once
    return chain;
  };

  void refreshQuota();

  return {
    get: (key) => cache.get(key) ?? null,
    keys: () => [...cache.keys()],
    estimateSize: () => size,
    set: (key, value) => {
      const prev = cache.get(key);
      if (prev === value) return; // nothing changes, nothing to flush
      const grow = key.length + value.length - (prev === undefined ? 0 : key.length + prev.length);
      if (grow > 0) {
        if (quotaBlocked) throw quotaExceededError();
        if (quota !== null && quota.usage + BYTES_PER_CHAR * (pendingChars() + grow) + QUOTA_HEADROOM_BYTES > quota.quota) {
          throw quotaExceededError();
        }
      }
      cache.set(key, value);
      size += grow;
      dirty.add(key);
      afterWrite();
    },
    remove: (key) => {
      const prev = cache.get(key);
      if (prev === undefined) return;
      cache.delete(key);
      size -= key.length + prev.length;
      dirty.add(key);
      afterWrite();
    },
    flush,
    persistNow,
    resume: () => {
      urgent = false;
    },
    pendingCount: () => dirty.size,
    dispose: () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

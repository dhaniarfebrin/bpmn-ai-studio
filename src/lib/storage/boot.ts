import { recordDiagnostic } from '../diagnostics';
import { setStoragePort } from '../storagePort';
import { createCachedPort, type CachedPort, type CachedPortOptions } from './cachedPort';
import { openIdbStore, type IdbStore, type OpenIdbOptions } from './idbStore';
import { readJournal } from './journal';
import { resetStorageHealth, setStorageHealth } from './storageHealth';

export const HYDRATE_WARN_CHARS = 25 * 1024 * 1024; // about 50 MB of UTF-16; proposal, unmeasured

export interface Hydrated {
  port: CachedPort;
  keys: number;
  chars: number;
  replayed: number;
}

/** Reads the whole store into memory, applies a leftover journal on top, and returns the port. */
export async function hydrateCachedPort(
  store: IdbStore,
  options: { estimate?: CachedPortOptions['estimate']; warnChars?: number } = {},
): Promise<Hydrated> {
  const map = await store.getAll();
  const journal = readJournal();
  for (const [key, value] of journal) {
    if (value === null) map.delete(key);
    else map.set(key, value);
  }
  let chars = 0;
  for (const [key, value] of map) chars += key.length + value.length;
  if (chars > (options.warnChars ?? HYDRATE_WARN_CHARS)) {
    recordDiagnostic('warn', 'Stored data is large', `${chars} characters in memory`);
  }
  const port = createCachedPort(store, {
    initial: map,
    initialDirty: journal.map(([key]) => key),
    estimate: options.estimate,
  });
  // Not awaited: the cache already has the values and the journal stays until the commit.
  if (journal.length > 0) void port.flush({ durability: 'strict' });
  return { port, keys: map.size, chars, replayed: journal.length };
}

export type StorageBoot =
  | { adapter: 'idb'; keys: number; chars: number; replayed: number }
  | { adapter: 'localStorage'; reason: string };

let active: { port: CachedPort; store: IdbStore; detach: () => void } | null = null;

function attachLeaveHandlers(port: CachedPort): () => void {
  const onVisibility = () => (document.visibilityState === 'hidden' ? port.persistNow() : port.resume());
  const onPageHide = () => port.persistNow();
  const onPageShow = () => port.resume();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
  };
}

/** The installed write-behind port, or null (flag off, fallback, or shut down). */
export function activeCachedPort(): CachedPort | null {
  return active?.port ?? null;
}

/** Tests: removes the listeners, disposes the port, closes the store, setStoragePort(null), resetStorageHealth(). */
export function shutdownStorage(): void {
  if (active) {
    active.detach();
    active.port.dispose();
    active.store.close();
    active = null;
  }
  setStoragePort(null);
  resetStorageHealth();
}

/** Opens IndexedDB, hydrates and installs the cached port. On any failure the localStorage adapter stays active. Never rejects. */
export async function bootStorage(options: OpenIdbOptions = {}): Promise<StorageBoot> {
  if (active) shutdownStorage();
  const started = performance.now();
  let store: IdbStore | null = null;
  try {
    store = await openIdbStore({
      ...options,
      onVersionChange: () => {
        setStorageHealth({ state: 'failed', reason: 'closed', failures: 0 });
        recordDiagnostic('error', 'IndexedDB was closed by a newer version in another tab');
        active?.port.dispose();
      },
    });
    const hydrated = await hydrateCachedPort(store);
    setStoragePort(hydrated.port);
    active = { port: hydrated.port, store, detach: attachLeaveHandlers(hydrated.port) };
    recordDiagnostic(
      'info',
      `Storage: IndexedDB, ${hydrated.keys} keys, ${hydrated.chars} chars, ${Math.round(performance.now() - started)} ms, ${hydrated.replayed} replayed`,
    );
    return { adapter: 'idb', keys: hydrated.keys, chars: hydrated.chars, replayed: hydrated.replayed };
  } catch (error) {
    store?.close();
    const reason = error instanceof Error ? error.message : String(error);
    recordDiagnostic('warn', 'IndexedDB unavailable; using localStorage', reason);
    // setStoragePort is NOT called: getStoragePort() stays the localStorage adapter, same as flag OFF.
    return { adapter: 'localStorage', reason };
  }
}

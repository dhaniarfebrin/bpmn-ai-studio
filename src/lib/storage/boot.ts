import { recordDiagnostic } from '../diagnostics';
import { setStoragePort } from '../storagePort';
import { createCachedPort, type CachedPort, type CachedPortOptions } from './cachedPort';
import {
  openStorageBroadcast,
  type ChannelFactory,
  type StorageBroadcast,
  browserChannel,
} from './broadcast';
import { openIdbStore, type IdbStore, type OpenIdbOptions } from './idbStore';
import { journalKeyOf, readJournal, readMigratedHint } from './journal';
import { replayOrphanJournals, watchJournals } from './journalSweep';
import { resetStorageHealth, setStorageHealth } from './storageHealth';
import { emitStorageChange } from './storageEvents';
import { setTabCoordination, type TabCoordination } from './tabCoordination';
import { browserTabLocks, holdTabLock, type TabLocks } from './tabLocks';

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
  options: {
    estimate?: CachedPortOptions['estimate'];
    warnChars?: number;
    journalKey?: string;
    onCommit?: CachedPortOptions['onCommit'];
  } = {}
): Promise<Hydrated> {
  const map = await store.getAll();
  const journal = readJournal(options.journalKey);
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
    journalKey: options.journalKey,
    onCommit: options.onCommit,
  });
  // Not awaited: the cache already has the values and the journal stays until the commit.
  if (journal.length > 0) void port.flush({ durability: 'strict' });
  return { port, keys: map.size, chars, replayed: journal.length };
}

export type StorageBoot =
  | { adapter: 'idb'; keys: number; chars: number; replayed: number }
  | { adapter: 'localStorage'; reason: string }
  /** A verified migration exists but IndexedDB cannot be opened: the localStorage copy would be stale, so the app must not start. */
  | { adapter: 'blocked'; reason: 'open-failed' | 'newer-version' };

export interface TabOptions {
  /** Default crypto.randomUUID(). */
  tabId?: string;
  /** undefined: browserTabLocks(). null: no locks. */
  locks?: TabLocks | null;
  /** Default browserChannel. */
  channel?: ChannelFactory;
  estimate?: CachedPortOptions['estimate'];
  warnChars?: number;
  /** Default emitStorageChange. Called after the cache adopted keys another tab stored. */
  onRemoteChange?: (keys: readonly string[]) => void;
}

export interface TabRuntime extends Hydrated {
  tabId: string;
  journalKey: string;
  /** Lock and cache controls for the sync engine; null without Web Locks. */
  coordination: TabCoordination | null;
  /** Stops the journal watch, closes the channel, disposes the port, releases the tab lock. Does not flush, clear the journal or close the store. */
  stop(): void;
}

/** Makes this page one tab of the app: owns a journal and a lock, replays dead tabs' journals, hydrates the port, and follows the other tabs. */
export async function startTab(store: IdbStore, options: TabOptions = {}): Promise<TabRuntime> {
  const tabId = options.tabId ?? crypto.randomUUID();
  const locks = options.locks === undefined ? browserTabLocks() : options.locks;
  const ownKey = journalKeyOf(tabId);
  const notify = options.onRemoteChange ?? emitStorageChange;
  if (locks === null)
    recordDiagnostic('info', 'Web Locks unavailable; journals are replayed without an owner check');
  const release = locks === null ? () => undefined : await holdTabLock(locks, tabId);
  let broadcast: StorageBroadcast | null = null;
  try {
    const orphanKeys = await replayOrphanJournals(store, ownKey, locks);
    const hydrated = await hydrateCachedPort(store, {
      estimate: options.estimate,
      warnChars: options.warnChars,
      journalKey: ownKey,
      onCommit: (keys) => broadcast?.announce(keys),
    });
    const adopt = (keys: string[]): void => {
      // Only keys whose value differs here: two tabs that write the same value at boot must not make each other stale.
      void hydrated.port.applyRemote(keys).then((changed) => {
        if (changed.length > 0) notify(changed);
      });
    };
    broadcast = openStorageBroadcast(tabId, adopt, options.channel ?? browserChannel);
    const channel = broadcast;
    const stopWatch =
      locks === null
        ? () => undefined
        : watchJournals({
            store,
            ownKey,
            locks,
            onReplayed: (keys) => {
              adopt(keys);
              channel.announce(keys);
            },
          });
    return {
      ...hydrated,
      replayed: hydrated.replayed + orphanKeys.length,
      tabId,
      journalKey: ownKey,
      coordination:
        locks === null
          ? null
          : {
              locks,
              flush: () => hydrated.port.flush(),
              refresh: async (prefixes, keys) => {
                const changed = await hydrated.port.refresh(prefixes, keys);
                if (changed.length > 0) notify(changed);
              },
            },
      stop: () => {
        stopWatch();
        channel.close();
        hydrated.port.dispose();
        release();
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

let active: { tab: TabRuntime; store: IdbStore; detach: () => void } | null = null;

function attachLeaveHandlers(port: CachedPort): () => void {
  const onVisibility = () =>
    document.visibilityState === 'hidden' ? port.persistNow() : port.resume();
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
  return active?.tab.port ?? null;
}

/** The journal key of the installed port, or null. */
export function activeJournalKey(): string | null {
  return active?.tab.journalKey ?? null;
}

/** Tests: removes the listeners, disposes the port, closes the store, setStoragePort(null), resetStorageHealth(). */
export function shutdownStorage(): void {
  if (active) {
    active.detach();
    active.tab.stop();
    active.store.close();
    active = null;
  }
  setStoragePort(null);
  setTabCoordination(null);
  resetStorageHealth();
}

export type BootOptions = OpenIdbOptions & TabOptions;

/** Opens IndexedDB, hydrates and installs the cached port. On any failure the localStorage adapter stays active. Never rejects. */
export async function bootStorage(options: BootOptions = {}): Promise<StorageBoot> {
  if (active) shutdownStorage();
  const started = performance.now();
  let store: IdbStore | null = null;
  try {
    store = await openIdbStore({
      ...options,
      onVersionChange: () => {
        setStorageHealth({ state: 'failed', reason: 'closed', failures: 0 });
        recordDiagnostic('error', 'IndexedDB was closed by a newer version in another tab');
        active?.tab.port.dispose();
      },
    });
    const { migrateFromLocalStorage, reconcileAfterDowngrade } = await import('./migrate');
    const migration = await migrateFromLocalStorage(store, { locks: options.locks });
    if (migration.kind === 'fallback') {
      // Nothing was committed: the app runs exactly as today on localStorage, without a red notice.
      store.close();
      return { adapter: 'localStorage', reason: `migration-${migration.reason}` };
    }
    const tab = await startTab(store, options);
    setStoragePort(tab.port);
    setTabCoordination(tab.coordination);
    active = { tab, store, detach: attachLeaveHandlers(tab.port) };
    try {
      await reconcileAfterDowngrade(tab.port, { locks: options.locks });
    } catch (error) {
      recordDiagnostic('warn', 'Storage reconcile after downgrade failed', String(error));
    }
    recordDiagnostic(
      'info',
      `Storage: IndexedDB, ${tab.keys} keys, ${tab.chars} chars, ${Math.round(performance.now() - started)} ms, ${tab.replayed} replayed`
    );
    return { adapter: 'idb', keys: tab.keys, chars: tab.chars, replayed: tab.replayed };
  } catch (error) {
    store?.close();
    const reason = error instanceof Error ? error.message : String(error);
    if (readMigratedHint()) {
      recordDiagnostic('error', 'IndexedDB cannot be opened after a verified migration; blocking', reason);
      return { adapter: 'blocked', reason: (error as { name?: unknown } | null)?.name === 'VersionError' ? 'newer-version' : 'open-failed' };
    }
    recordDiagnostic('warn', 'IndexedDB unavailable; using localStorage', reason);
    // setStoragePort is NOT called: getStoragePort() stays the localStorage adapter, same as flag OFF.
    return { adapter: 'localStorage', reason };
  }
}

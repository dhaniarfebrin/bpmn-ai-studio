import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDiagramSync, writeDiagramSync } from '../cloud/syncState';
import { clearDiagnostics, getDiagnostics } from '../diagnostics';
import { getStoragePort } from '../storagePort';
import { memoryKvStore } from '../testing/memoryKvStore';
import { activeCachedPort, activeJournalKey, bootStorage, hydrateCachedPort, shutdownStorage } from './boot';
import { IDB_STORE, openIdbStore } from './idbStore';
import { JOURNAL_KEY, JOURNAL_TAB_PREFIX, readJournal, writeJournal } from './journal';
import { getStorageHealth } from './storageHealth';

let counter = 0;
const nextName = () => `t-boot-${(counter += 1)}`;
const diagnostics = (message: string) => getDiagnostics().filter((entry) => entry.message === message);

beforeEach(() => {
  localStorage.clear();
  clearDiagnostics();
});

afterEach(() => {
  shutdownStorage();
  Reflect.deleteProperty(document, 'visibilityState');
  vi.unstubAllGlobals();
});

describe('bootStorage', () => {
  it('boots onto IndexedDB: getStoragePort() is the cached port and activeCachedPort() is set', async () => {
    const result = await bootStorage({ name: nextName() });
    expect(result).toMatchObject({ adapter: 'idb', keys: 0, replayed: 0 });
    expect(activeCachedPort()).not.toBeNull();
    expect(getStoragePort()).toBe(activeCachedPort());
  });

  it('a value written and flushed is read back after shutdownStorage() and a second bootStorage()', async () => {
    const name = nextName();
    await bootStorage({ name });
    getStoragePort()!.set('k', 'v');
    await activeCachedPort()!.flush();
    shutdownStorage();
    const second = await bootStorage({ name });
    expect(second).toMatchObject({ adapter: 'idb', keys: 1 });
    expect(getStoragePort()!.get('k')).toBe('v');
  });

  it('existing callers work over it', async () => {
    const name = nextName();
    const state = { cloudId: 'c', rev: 1, dirty: true };
    await bootStorage({ name });
    writeDiagramSync('d1', state);
    await activeCachedPort()!.flush();
    shutdownStorage();
    await bootStorage({ name });
    expect(readDiagramSync('d1')).toEqual(state);
  });

  it('falls back when IndexedDB is missing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const result = await bootStorage({ name: nextName() });
    expect(result.adapter).toBe('localStorage');
    expect(activeCachedPort()).toBeNull();
    getStoragePort()!.set('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
    expect(diagnostics('IndexedDB unavailable; using localStorage')).toHaveLength(1);
    expect(getDiagnostics().filter((entry) => entry.level === 'warn')).toHaveLength(1);
  });

  it('falls back when the open times out', async () => {
    vi.spyOn(indexedDB, 'open').mockReturnValue(new IDBOpenDBRequest());
    const result = await bootStorage({ name: nextName(), timeoutMs: 20 });
    expect(result).toMatchObject({ adapter: 'localStorage' });
    expect(getStoragePort()).not.toBe(activeCachedPort());
  });

  it('falls back when hydrate fails and closes the store', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new Error('read failed');
    });
    const close = vi.spyOn(IDBDatabase.prototype, 'close');
    const result = await bootStorage({ name: nextName() });
    expect(result).toEqual({ adapter: 'localStorage', reason: 'read failed' });
    expect(close).toHaveBeenCalled();
  });

  it('replays a journal on top of stored data, commits it with durability strict, then the journal is gone', async () => {
    const name = nextName();
    const seed = await openIdbStore({ name });
    await seed.writeBatch([['a', 'old'], ['d', 'x']], []);
    seed.close();
    writeJournal([['a', 'new'], ['d', null], ['n', '1']]);
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
    const result = await bootStorage({ name });
    expect(result).toMatchObject({ adapter: 'idb', replayed: 3 });
    const port = getStoragePort()!;
    expect(port.get('a')).toBe('new');
    expect(port.get('d')).toBeNull();
    expect(port.get('n')).toBe('1');
    await activeCachedPort()!.flush();
    expect(transaction).toHaveBeenCalledWith(IDB_STORE, 'readwrite', { durability: 'strict' });
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
    shutdownStorage();
    const check = await openIdbStore({ name });
    expect(await check.getAll()).toEqual(new Map([['a', 'new'], ['n', '1']]));
    check.close();
  });

  it('replay is idempotent', async () => {
    const store = memoryKvStore(new Map([['a', 'old']]));
    writeJournal([['a', 'new'], ['b', null]]);
    store.failNext(new Error('disk'), 5);
    const first = await hydrateCachedPort(store);
    await first.port.flush();
    first.port.dispose();
    expect(readJournal()).toEqual([['a', 'new'], ['b', null]]);
    expect(first.port.get('a')).toBe('new');
    expect(first.port.get('b')).toBeNull();

    const second = await hydrateCachedPort(memoryKvStore(store.data));
    await second.port.flush();
    second.port.dispose();
    expect(second.port.get('a')).toBe('new');
    expect(second.port.get('b')).toBeNull();
    expect(store.data).toEqual(new Map([['a', 'new']]));
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
  });

  it('hydrated data above warnChars records a warn diagnostic', async () => {
    const { port } = await hydrateCachedPort(memoryKvStore(new Map([['key', 'value']])), { warnChars: 3 });
    port.dispose();
    expect(diagnostics('Stored data is large')).toHaveLength(1);
  });
});

describe('leave handlers', () => {
  it('visibilitychange to hidden writes the journal and flushes', async () => {
    const name = nextName();
    await bootStorage({ name });
    getStoragePort()!.set('a', '1');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(readJournal(activeJournalKey()!)).toEqual([['a', '1']]);
    await activeCachedPort()!.flush();
    expect(localStorage.getItem(activeJournalKey()!)).toBeNull();
    shutdownStorage();
    await bootStorage({ name });
    expect(getStoragePort()!.get('a')).toBe('1');
  });

  it('pagehide does the same; pageshow ends urgent mode', async () => {
    await bootStorage({ name: nextName() });
    const port = getStoragePort()!;
    port.set('a', '1');
    window.dispatchEvent(new Event('pagehide'));
    expect(readJournal(activeJournalKey()!)).toEqual([['a', '1']]);
    await activeCachedPort()!.flush();
    window.dispatchEvent(new Event('pageshow'));
    port.set('b', '2');
    expect(localStorage.getItem(activeJournalKey()!)).toBeNull();
  });

  it('shutdownStorage() removes the listeners and restores the localStorage adapter', async () => {
    await bootStorage({ name: nextName() });
    const port = getStoragePort()!;
    const key = activeJournalKey()!;
    shutdownStorage();
    port.set('z', '1');
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(key)).toBeNull();
    expect(activeCachedPort()).toBeNull();
    getStoragePort()!.set('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
  });
});

describe('version change', () => {
  it('sets health failed with reason closed', async () => {
    const name = nextName();
    await bootStorage({ name });
    const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(IDB_STORE)) request.result.createObjectStore(IDB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(getStorageHealth()).toEqual({ state: 'failed', reason: 'closed', failures: 0 });
    upgraded.close();
  });
});

describe('tab runtime', () => {
  it('activeJournalKey is a per-tab key after boot and null after shutdown', async () => {
    await bootStorage({ name: nextName() });
    expect(activeJournalKey()?.startsWith(JOURNAL_TAB_PREFIX)).toBe(true);
    shutdownStorage();
    expect(activeJournalKey()).toBeNull();
  });

  it('two boots in a row get different journal keys', async () => {
    const name = nextName();
    await bootStorage({ name });
    const first = activeJournalKey();
    shutdownStorage();
    await bootStorage({ name });
    expect(activeJournalKey()).not.toBe(first);
  });

  it('without Web Locks it records an info diagnostic', async () => {
    await bootStorage({ name: nextName(), locks: null });
    expect(diagnostics('Web Locks unavailable; journals are replayed without an owner check')).toHaveLength(1);
  });
});

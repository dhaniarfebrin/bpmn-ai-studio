import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDB_STORE, openIdbStore, type IdbStore } from './idbStore';

let counter = 0;
const nextName = () => `t-idb-${(counter += 1)}`;
const opened: IdbStore[] = [];

async function open(name = nextName(), extra: Parameters<typeof openIdbStore>[0] = {}) {
  const store = await openIdbStore({ name, ...extra });
  opened.push(store);
  return store;
}

afterEach(() => {
  for (const store of opened.splice(0)) store.close();
  vi.unstubAllGlobals();
});

describe('idbStore', () => {
  it('a new database reads back empty', async () => {
    const store = await open();
    expect((await store.getAll()).size).toBe(0);
  });

  it('writeBatch stores puts and getAll returns them as a Map', async () => {
    const store = await open();
    await store.writeBatch([['a', '1'], ['b', '2']], []);
    expect(await store.getAll()).toEqual(new Map([['a', '1'], ['b', '2']]));
  });

  it('writeBatch applies puts and deletes in one call', async () => {
    const store = await open();
    await store.writeBatch([['a', '1'], ['b', '2']], []);
    await store.writeBatch([['c', '3']], ['a']);
    expect(await store.getAll()).toEqual(new Map([['b', '2'], ['c', '3']]));
  });

  it('an empty batch resolves without opening a transaction', async () => {
    const store = await open();
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await store.writeBatch([], []);
    expect(spy).not.toHaveBeenCalled();
  });

  it('a failing batch stores nothing and rejects with the error', async () => {
    const store = await open();
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(store.writeBatch([['a', '1']], ['b'])).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect((await store.getAll()).has('a')).toBe(false);
  });

  it('keeps an empty string value and non-ASCII text', async () => {
    const store = await open();
    await store.writeBatch([['e', ''], ['é😀', 'ü😀']], []);
    expect(await store.getAll()).toEqual(new Map([['e', ''], ['é😀', 'ü😀']]));
  });

  it('data survives close and reopen under the same name', async () => {
    const name = nextName();
    const first = await open(name);
    await first.writeBatch([['a', '1']], []);
    first.close();
    const second = await open(name);
    expect(await second.getAll()).toEqual(new Map([['a', '1']]));
  });

  it('rejects when the open does not finish within the timeout', async () => {
    vi.spyOn(indexedDB, 'open').mockReturnValue(new IDBOpenDBRequest());
    await expect(openIdbStore({ name: nextName(), timeoutMs: 20 })).rejects.toThrow(/timed out/);
  });

  it('rejects when IndexedDB is missing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(openIdbStore({ name: nextName() })).rejects.toThrow(/not available/);
  });

  it('rejects when indexedDB.open throws', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    await expect(openIdbStore({ name: nextName() })).rejects.toMatchObject({ name: 'SecurityError' });
  });

  it('closes itself and calls onVersionChange when a higher version is opened', async () => {
    const name = nextName();
    const onVersionChange = vi.fn();
    const store = await open(name, { onVersionChange });
    const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(IDB_STORE)) request.result.createObjectStore(IDB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(onVersionChange).toHaveBeenCalledTimes(1);
    await expect(store.writeBatch([['a', '1']], [])).rejects.toBeTruthy();
    upgraded.close();
  });

  it('rejects when the upgrade is blocked', async () => {
    const name = nextName();
    const raw = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await expect(openIdbStore({ name, version: 2, timeoutMs: 200 })).rejects.toThrow(/blocked/);
    raw.close();
  });

  it('passes the durability option to the transaction', async () => {
    const store = await open();
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await store.writeBatch([['a', '1']], [], { durability: 'strict' });
    expect(spy).toHaveBeenCalledWith(IDB_STORE, 'readwrite', { durability: 'strict' });
  });
});

describe('idbStore getMany', () => {
  it('returns the present keys only', async () => {
    const store = await open();
    await store.writeBatch([['a', '1'], ['b', '2']], []);
    expect(await store.getMany(['a', 'x', 'b'])).toEqual(new Map([['a', '1'], ['b', '2']]));
  });

  it('an empty key list resolves an empty Map without a transaction', async () => {
    const store = await open();
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
    expect((await store.getMany([])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('sees a value written by a second connection to the same database', async () => {
    const name = nextName();
    const first = await open(name);
    const second = await open(name);
    await second.writeBatch([['k', 'v']], []);
    expect(await first.getMany(['k'])).toEqual(new Map([['k', 'v']]));
  });
});

describe('idbStore getPrefixed', () => {
  it('I-new: returns only the prefixed keys, from several prefixes in one call', async () => {
    const store = await open();
    await store.writeBatch([['a.1', '1'], ['a.2', '2'], ['b.1', '3'], ['c.1', '4'], ['ab', '5']], []);
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
    expect(await store.getPrefixed(['a.', 'b.'])).toEqual(new Map([['a.1', '1'], ['a.2', '2'], ['b.1', '3']]));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('an empty prefix list resolves an empty Map', async () => {
    const store = await open();
    expect((await store.getPrefixed([])).size).toBe(0);
  });
});

describe('putIfAbsent', () => {
  it('P1 stores everything once, then reports false and writes nothing', async () => {
    const store = await open();
    expect(await store.putIfAbsent('g', [['g', '1'], ['a', '2']])).toBe(true);
    expect(await store.putIfAbsent('g', [['g', 'x'], ['b', '3']])).toBe(false);
    expect(await store.getAll()).toEqual(new Map([['g', '1'], ['a', '2']]));
  });

  it('P2 an abort leaves nothing and keeps the error name', async () => {
    const store = await open();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(store.putIfAbsent('g', [['g', '1'], ['a', '2']])).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect((await store.getAll()).size).toBe(0);
  });
});

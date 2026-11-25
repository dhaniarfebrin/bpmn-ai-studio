export const IDB_NAME = 'bpmn-studio';
export const IDB_VERSION = 1;
export const IDB_STORE = 'kv'; // out-of-line string keys, string values, no keyPath, no index
export const IDB_OPEN_TIMEOUT_MS = 3000; // proposal, unmeasured

export type KvEntry = readonly [key: string, value: string];

export interface IdbStore {
  /** Every key and value. Entries whose key or value is not a string are skipped. */
  getAll(): Promise<Map<string, string>>;
  /** The stored values of these keys in ONE readonly transaction. A key that is absent (or not a string) is absent from the Map. */
  getMany(keys: readonly string[]): Promise<Map<string, string>>;
  /** Every key that starts with one of these prefixes, with its value, in ONE readonly transaction. Entries whose key or value is not a string are skipped. */
  getPrefixed(prefixes: readonly string[]): Promise<Map<string, string>>;
  /** All puts and deletes in ONE readwrite transaction: all are stored or none. Rejects with the transaction's error. */
  writeBatch(puts: readonly KvEntry[], deletes: readonly string[], options?: IDBTransactionOptions): Promise<void>;
  /**
   * ONE readwrite transaction: when `guardKey` already holds a value nothing is written and it resolves false;
   * otherwise all `puts` (they include `guardKey`) are stored and it resolves true. Rejects like writeBatch.
   */
  putIfAbsent(guardKey: string, puts: readonly KvEntry[], options?: IDBTransactionOptions): Promise<boolean>;
  close(): void;
}

export interface OpenIdbOptions {
  name?: string; // default IDB_NAME (tests pass a unique name)
  version?: number; // default IDB_VERSION
  timeoutMs?: number; // default IDB_OPEN_TIMEOUT_MS
  /** Another tab opened a higher version: this connection is already closed when it is called. */
  onVersionChange?: () => void;
}

// A DOMException is not an Error in every realm (jsdom); keep it so callers can still read its name (QuotaExceededError).
const toError = (error: unknown): Error =>
  error instanceof Error || (typeof DOMException !== 'undefined' && error instanceof DOMException)
    ? (error as Error)
    : new Error(String(error));

function wrap(db: IDBDatabase): IdbStore {
  return {
    getAll: () =>
      new Promise<Map<string, string>>((resolve, reject) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const keys = store.getAllKeys();
          const values = store.getAll();
          tx.oncomplete = () => {
            const map = new Map<string, string>();
            keys.result.forEach((key, i) => {
              const value: unknown = values.result[i];
              if (typeof key === 'string' && typeof value === 'string') map.set(key, value);
            });
            resolve(map);
          };
          tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read failed'));
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read failed'));
        } catch (error) {
          reject(toError(error));
        }
      }),
    getMany: (keys) =>
      new Promise<Map<string, string>>((resolve, reject) => {
        if (keys.length === 0) {
          resolve(new Map());
          return;
        }
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const requests = keys.map((key) => [key, store.get(key)] as const);
          tx.oncomplete = () => {
            const map = new Map<string, string>();
            for (const [key, request] of requests) {
              const value: unknown = request.result;
              if (typeof value === 'string') map.set(key, value);
            }
            resolve(map);
          };
          tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read failed'));
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read failed'));
        } catch (error) {
          reject(toError(error));
        }
      }),
    getPrefixed: (prefixes) =>
      new Promise<Map<string, string>>((resolve, reject) => {
        if (prefixes.length === 0) {
          resolve(new Map());
          return;
        }
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const requests = prefixes.map((prefix) => {
            const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
            return [store.getAllKeys(range), store.getAll(range)] as const;
          });
          tx.oncomplete = () => {
            const map = new Map<string, string>();
            for (const [keys, values] of requests) {
              keys.result.forEach((key, i) => {
                const value: unknown = values.result[i];
                if (typeof key === 'string' && typeof value === 'string') map.set(key, value);
              });
            }
            resolve(map);
          };
          tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read failed'));
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB read failed'));
        } catch (error) {
          reject(toError(error));
        }
      }),
    writeBatch: (puts, deletes, options) =>
      new Promise<void>((resolve, reject) => {
        if (puts.length === 0 && deletes.length === 0) {
          resolve();
          return;
        }
        let tx: IDBTransaction;
        try {
          tx = db.transaction(IDB_STORE, 'readwrite', options);
        } catch (error) {
          reject(toError(error));
          return;
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
        try {
          const store = tx.objectStore(IDB_STORE);
          for (const [key, value] of puts) store.put(value, key);
          for (const key of deletes) store.delete(key);
        } catch (error) {
          try {
            tx.abort();
          } catch {
            // already finished
          }
          reject(toError(error));
        }
      }),
    putIfAbsent: (guardKey, puts, options) =>
      new Promise<boolean>((resolve, reject) => {
        let tx: IDBTransaction;
        try {
          tx = db.transaction(IDB_STORE, 'readwrite', options);
        } catch (error) {
          reject(toError(error));
          return;
        }
        let written = false;
        tx.oncomplete = () => resolve(written);
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
        try {
          const store = tx.objectStore(IDB_STORE);
          const guard = store.get(guardKey);
          guard.onsuccess = () => {
            if (guard.result !== undefined) return;
            try {
              for (const [key, value] of puts) store.put(value, key);
              written = true;
            } catch (error) {
              try {
                tx.abort();
              } catch {
                // already finished
              }
              reject(toError(error));
            }
          };
        } catch (error) {
          try {
            tx.abort();
          } catch {
            // already finished
          }
          reject(toError(error));
        }
      }),
    close: () => db.close(),
  };
}

/** Rejects when IndexedDB is missing, throws, errors, is blocked, or does not open within the timeout. */
export function openIdbStore(options: OpenIdbOptions = {}): Promise<IdbStore> {
  const { name = IDB_NAME, version = IDB_VERSION, timeoutMs = IDB_OPEN_TIMEOUT_MS, onVersionChange } = options;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(toError(error));
    };
    const timer = setTimeout(() => fail(new Error(`IndexedDB open timed out after ${timeoutMs} ms`)), timeoutMs);
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
      request = indexedDB.open(name, version);
    } catch (error) {
      fail(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    request.onblocked = () => fail(new Error('IndexedDB open blocked by another tab'));
    request.onerror = () => fail(request.error ?? new Error('IndexedDB open failed'));
    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        db.close(); // opened after the timeout or the blocked event: nobody uses it
        return;
      }
      settled = true;
      clearTimeout(timer);
      db.onversionchange = () => {
        db.close();
        onVersionChange?.();
      };
      resolve(wrap(db));
    };
  });
}

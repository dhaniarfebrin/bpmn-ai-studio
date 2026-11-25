import type { IdbStore, KvEntry } from '../storage/idbStore';

export interface MemoryKvStore extends IdbStore {
  data: Map<string, string>;
  /** Every writeBatch or putIfAbsent call that was applied, in order. */
  batches: Array<{ puts: KvEntry[]; deletes: string[]; options?: IDBTransactionOptions }>;
  /** The next `times` writeBatch or putIfAbsent calls reject with `error` and store nothing. */
  failNext(error: unknown, times?: number): void;
  /** The next writeBatch or putIfAbsent call waits; it is applied when the returned function is called. */
  hold(): () => void;
}

/** In-memory IdbStore for tests. `data` is used as the backing Map (not copied) when given. */
export function memoryKvStore(data: Map<string, string> = new Map()): MemoryKvStore {
  const batches: MemoryKvStore['batches'] = [];
  let failures: unknown[] = [];
  let held: Promise<void> | null = null;
  const apply = (puts: readonly KvEntry[], deletes: readonly string[], options?: IDBTransactionOptions) => {
    for (const [key, value] of puts) data.set(key, value);
    for (const key of deletes) data.delete(key);
    batches.push({ puts: [...puts], deletes: [...deletes], options });
  };
  // Throws at once for failNext; returns a promise only while hold() is active, so an ungated write still applies synchronously.
  const gate = (): Promise<void> | undefined => {
    if (failures.length > 0) {
      const [error, ...rest] = failures;
      failures = rest;
      throw error;
    }
    const wait = held;
    held = null;
    return wait ?? undefined;
  };
  return {
    data,
    batches,
    getAll: () => Promise.resolve(new Map(data)),
    getMany: (keys) => {
      const found = new Map<string, string>();
      for (const key of keys) {
        const value = data.get(key);
        if (value !== undefined) found.set(key, value);
      }
      return Promise.resolve(found);
    },
    getPrefixed: (prefixes) => {
      const found = new Map<string, string>();
      for (const [key, value] of data) if (prefixes.some((prefix) => key.startsWith(prefix))) found.set(key, value);
      return Promise.resolve(found);
    },
    writeBatch: async (puts, deletes, options) => {
      const wait = gate();
      if (wait) await wait;
      apply(puts, deletes, options);
    },
    putIfAbsent: async (guardKey, puts, options) => {
      const wait = gate();
      if (wait) await wait;
      if (data.has(guardKey)) return false;
      apply(puts, [], options);
      return true;
    },
    close: () => undefined,
    failNext: (error, times = 1) => {
      failures = [...failures, ...Array.from({ length: times }, () => error)];
    },
    hold: () => {
      let release: () => void = () => undefined;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

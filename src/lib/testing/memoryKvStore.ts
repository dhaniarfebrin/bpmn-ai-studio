import type { IdbStore, KvEntry } from '../storage/idbStore';

export interface MemoryKvStore extends IdbStore {
  data: Map<string, string>;
  /** Every writeBatch call that was applied, in order. */
  batches: Array<{ puts: KvEntry[]; deletes: string[]; options?: IDBTransactionOptions }>;
  /** The next `times` writeBatch calls reject with `error` and store nothing. */
  failNext(error: unknown, times?: number): void;
  /** The next writeBatch call waits; it is applied when the returned function is called. */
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
    writeBatch: async (puts, deletes, options) => {
      if (failures.length > 0) {
        const [error, ...rest] = failures;
        failures = rest;
        throw error;
      }
      if (held) {
        const gate = held;
        held = null;
        await gate;
      }
      apply(puts, deletes, options);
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

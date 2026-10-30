import type { StoragePort } from '../storagePort';

/** In-memory StoragePort for tests; `limit` (UTF-16 code units) makes `set` throw like a full quota. */
export function memoryStoragePort(limit = Infinity): StoragePort & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const size = () => [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      const next = size() - (data.has(key) ? key.length + data.get(key)!.length : 0) + key.length + value.length;
      if (next > limit) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      data.set(key, value);
    },
    remove: (key) => void data.delete(key),
    keys: () => [...data.keys()],
    estimateSize: size,
  };
}

import { createFormSpec, type Field, type FormSpec } from './formSpec';

/** Test helpers: build stored fields and forms with stable ids. */
export function field(key: string, patch: Partial<Field> = {}): Field {
  return { id: `id_${key}`, origin: 'user', key, kind: 'text', label: key, ...patch };
}

export function form(fields: Field[], taskId = 't1'): FormSpec {
  return createFormSpec(taskId, { fields });
}

/** Deterministic id source for ops: id1, id2, ... */
export function ids(prefix = 'n'): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

/** Small seeded PRNG (mulberry32) for property-style tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

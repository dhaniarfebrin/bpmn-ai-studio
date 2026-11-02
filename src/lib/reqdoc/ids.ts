import { REQ_KINDS, type ReqKind } from './model';

/**
 * Stable requirement ids. A number is issued the first time a source (a task, a field, a rule)
 * is seen, in the order the caller lists them, and kept forever: a source that disappears keeps
 * its number in `issued`, and `next` only grows, so a number is never given to another source.
 * A signed document therefore keeps its meaning when the diagram changes. Pure: every call
 * returns a new registry and leaves the input untouched.
 */
export interface IdRegistry {
  /** `<kind>:<sourceKey>` -> number. Retired sources stay here. */
  issued: Record<string, number>;
  /** Highest number issued per kind. */
  next: Partial<Record<ReqKind, number>>;
}

export function emptyRegistry(): IdRegistry {
  return { issued: {}, next: {} };
}

const registryKey = (kind: ReqKind, sourceKey: string) => `${kind}:${sourceKey}`;

/** `FR-03`: two digits at least, more when the number needs them. */
export function formatReqId(kind: ReqKind, n: number): string {
  return `${kind}-${String(n).padStart(2, '0')}`;
}

export function parseReqId(id: string): { kind: ReqKind; n: number } | null {
  const m = /^([A-Z]+)-(\d+)$/.exec(id);
  if (!m || !(REQ_KINDS as readonly string[]).includes(m[1])) return null;
  const n = Number(m[2]);
  return n >= 1 ? { kind: m[1] as ReqKind, n } : null;
}

/**
 * Gives every source key an id of `kind`. Known keys keep their number; unknown keys get the next
 * free numbers in list order. Returns the new registry and the printed id per key.
 */
export function assignIds(
  registry: IdRegistry,
  kind: ReqKind,
  sourceKeys: readonly string[],
): { registry: IdRegistry; ids: Map<string, string> } {
  const issued = { ...registry.issued };
  let top = registry.next[kind] ?? 0;
  const ids = new Map<string, string>();
  for (const key of sourceKeys) {
    const rk = registryKey(kind, key);
    if (issued[rk] === undefined) issued[rk] = ++top;
    ids.set(key, formatReqId(kind, issued[rk]));
  }
  return { registry: { issued, next: { ...registry.next, [kind]: top } }, ids };
}

/** Reads a stored registry. Anything malformed gives an empty one; `next` is never below the issued numbers. */
export function parseRegistry(raw: unknown): IdRegistry {
  if (!raw || typeof raw !== 'object') return emptyRegistry();
  const { issued: rawIssued, next: rawNext } = raw as { issued?: unknown; next?: unknown };
  const reg = emptyRegistry();
  if (rawIssued && typeof rawIssued === 'object') {
    for (const [k, v] of Object.entries(rawIssued)) {
      const kind = k.split(':', 1)[0] as ReqKind;
      if (!REQ_KINDS.includes(kind) || !k.includes(':')) continue;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) continue;
      reg.issued[k] = v;
      reg.next[kind] = Math.max(reg.next[kind] ?? 0, v);
    }
  }
  if (rawNext && typeof rawNext === 'object') {
    for (const kind of REQ_KINDS) {
      const v = (rawNext as Record<string, unknown>)[kind];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 1)
        reg.next[kind] = Math.max(reg.next[kind] ?? 0, v);
    }
  }
  return reg;
}

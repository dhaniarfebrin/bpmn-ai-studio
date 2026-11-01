import type { Cond, Field } from './formSpec';

/** A value as the preview form holds it: input strings, numbers, booleans, or a checklist. */
export type FormValue = string | number | boolean | string[] | null | undefined;
export type FormValues = Record<string, FormValue>;

/** Conditions are data. No `eval`, no expression strings. */

export function depsOf(cond: Cond): string[] {
  return [cond.field];
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** True when the person answered. `false` is an answer; an empty string, empty list or missing value is not. */
export function isFilled(v: FormValue): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function equalsOne(value: FormValue, expected: string | number | boolean): boolean {
  if (!isFilled(value)) return false;
  if (Array.isArray(value)) return value.includes(String(expected));
  if (typeof expected === 'boolean') {
    if (typeof value === 'boolean') return value === expected;
    return value === String(expected);
  }
  if (typeof expected === 'number') return toNumber(value) === expected;
  return String(value) === expected;
}

function compare(value: FormValue, expected: unknown): number | undefined {
  const a = toNumber(value);
  const b = toNumber(expected);
  if (a !== undefined && b !== undefined) return a - b;
  // ISO dates compare as text.
  if (typeof value === 'string' && typeof expected === 'string' && value !== '' && expected !== '')
    return value < expected ? -1 : value > expected ? 1 : 0;
  return undefined;
}

export function matches(cond: Cond, values: FormValues): boolean {
  const value = values[cond.field];
  const expected = cond.value;
  switch (cond.op) {
    case 'filled':
      return isFilled(value);
    case 'empty':
      return !isFilled(value);
    case 'eq':
      return expected !== undefined && !Array.isArray(expected) && equalsOne(value, expected);
    case 'neq':
      return expected !== undefined && !Array.isArray(expected) && !equalsOne(value, expected);
    case 'in':
      return Array.isArray(expected) && expected.some((e) => equalsOne(value, e));
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (!isFilled(value)) return false;
      const d = compare(value, expected);
      if (d === undefined) return false;
      return cond.op === 'gt'
        ? d > 0
        : cond.op === 'gte'
          ? d >= 0
          : cond.op === 'lt'
            ? d < 0
            : d <= 0;
    }
  }
}

/** Fields whose `showIf` points at `key`. */
export function dependentsOf(fields: readonly Field[], key: string): Field[] {
  return fields.filter((f) => f.showIf && depsOf(f.showIf).includes(key));
}

/**
 * Ids of the fields hidden by their `showIf`.
 * A hidden field counts as unanswered for the fields that depend on it, so chains resolve.
 * A broken reference (unknown key) or a self reference means the field stays visible.
 */
export function hiddenFieldIds(fields: readonly Field[], values: FormValues): Set<string> {
  const keys = new Set(fields.map((f) => f.key));
  let hidden = new Set<string>();
  for (let pass = 0; pass <= fields.length; pass++) {
    const masked: FormValues = { ...values };
    for (const f of fields) if (hidden.has(f.id)) delete masked[f.key];
    const next = new Set<string>();
    for (const f of fields) {
      const cond = f.showIf;
      if (!cond || cond.field === f.key || !keys.has(cond.field)) continue;
      if (!matches(cond, masked)) next.add(f.id);
    }
    if (next.size === hidden.size && [...next].every((id) => hidden.has(id))) return next;
    hidden = next;
  }
  return hidden;
}

/** Values without the entries of hidden fields: a hidden field submits nothing and is not validated. */
export function visibleValues(fields: readonly Field[], values: FormValues): FormValues {
  const hidden = hiddenFieldIds(fields, values);
  const out: FormValues = { ...values };
  for (const f of fields) if (hidden.has(f.id)) delete out[f.key];
  return out;
}

/** Keys that sit on a `showIf` cycle (A shows on B, B shows on A), or an empty list. */
export function condCycleKeys(fields: readonly Field[]): string[] {
  const next = new Map<string, string>();
  const keys = new Set(fields.map((f) => f.key));
  for (const f of fields)
    if (f.showIf && keys.has(f.showIf.field) && f.showIf.field !== f.key)
      next.set(f.key, f.showIf.field);
  const onCycle = new Set<string>();
  for (const start of next.keys()) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur !== undefined && !path.includes(cur)) {
      path.push(cur);
      cur = next.get(cur);
    }
    if (cur !== undefined) for (const k of path.slice(path.indexOf(cur))) onCycle.add(k);
  }
  return [...onCycle];
}

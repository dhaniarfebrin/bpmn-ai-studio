import { condCycleKeys } from './formConditions';
import {
  FORM_LIMITS,
  FieldSchema,
  FormSpecSchema,
  allowedProps,
  allowedRules,
  isChoiceKind,
  isValidKey,
  keyFromLabel,
  omitKeys,
  newFieldId,
  uniqueKey,
  type Cond,
  type Field,
  type FieldKind,
  type FieldOption,
  type FormSpec,
  type RuleKey,
} from './formSpec';

/**
 * Pure operations on a FormSpec. Every op returns a result and never `undefined`.
 * On failure the previous spec comes back untouched with an error code; the spec is never half changed.
 * A no-op returns the same spec reference so the history can skip it.
 */

export type OpErrorCode =
  | 'notFound'
  | 'keyInvalid'
  | 'keyTaken'
  | 'invalidField'
  | 'invalidForm'
  | 'optionsRequired'
  | 'condSelf'
  | 'condRefMissing'
  | 'condCycle'
  | 'limit';

export type OpResult =
  { ok: true; spec: FormSpec } | { ok: false; spec: FormSpec; error: OpErrorCode; detail?: string };

const ok = (spec: FormSpec): OpResult => ({ ok: true, spec });
const fail = (spec: FormSpec, error: OpErrorCode, detail?: string): OpResult => ({
  ok: false,
  spec,
  error,
  detail,
});

type Locked = 'id' | 'origin' | 'edited';
/** What a caller supplies to create a field. Key defaults to one made from the label. */
export type FieldDraft = Partial<Omit<Field, Locked | 'kind' | 'label'>> & {
  kind: FieldKind;
  label: string;
};
/** Props to change. `undefined` clears an optional prop. `kind` goes through `changeKind`. */
export type FieldPatch = Partial<Omit<Field, Locked | 'kind'>>;
export interface FormPatch {
  title?: string;
  description?: string;
  submitLabel?: string;
  columns?: 1 | 2;
  locked?: boolean;
}

export interface Placement {
  /** Insert at this index (clamped). */
  index?: number;
  /** Insert right after this field. Wins over `index`. */
  afterId?: string;
}
export interface IdSource {
  newId?: () => string;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
  );
}

/** Drop undefined props, and an empty `rules` object. */
function compact<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (k === 'rules' && v && typeof v === 'object') {
      const rules = compact(v as object);
      if (Object.keys(rules).length === 0) continue;
      out[k] = rules;
    } else out[k] = v;
  }
  return out as T;
}

function checkField(spec: FormSpec, field: Field): OpResult | null {
  const parsed = FieldSchema.safeParse(field);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const optionsMissing = isChoiceKind(field.kind) && !field.options?.length;
    return fail(
      spec,
      optionsMissing ? 'optionsRequired' : 'invalidField',
      `${first.path.join('.') || 'field'}: ${first.message}`
    );
  }
  return null;
}

function checkCond(spec: FormSpec, field: Field, cond: Cond | undefined): OpResult | null {
  if (!cond) return null;
  if (cond.field === field.key) return fail(spec, 'condSelf');
  if (!spec.fields.some((f) => f.key === cond.field && f.id !== field.id))
    return fail(spec, 'condRefMissing', cond.field);
  return null;
}

const withFields = (spec: FormSpec, fields: Field[]): FormSpec => ({ ...spec, fields });
const keysOf = (spec: FormSpec, exceptId?: string) =>
  new Set(spec.fields.filter((f) => f.id !== exceptId).map((f) => f.key));

/** AI field changed by an op: mark it so regenerate keeps it. User fields need no mark. */
const touched = (f: Field): Field => (f.origin === 'ai' && !f.edited ? { ...f, edited: true } : f);

function placeIndex(spec: FormSpec, at: Placement | undefined): number {
  const len = spec.fields.length;
  if (at?.afterId !== undefined) {
    const i = spec.fields.findIndex((f) => f.id === at.afterId);
    if (i >= 0) return i + 1;
  }
  if (at?.index === undefined) return len;
  return Math.max(0, Math.min(len, Math.trunc(at.index)));
}

export function addField(spec: FormSpec, draft: FieldDraft, at?: Placement & IdSource): OpResult {
  if (spec.fields.length >= FORM_LIMITS.fields) return fail(spec, 'limit');
  const base = draft.key ?? keyFromLabel(draft.label || draft.kind, draft.kind);
  if (draft.key !== undefined) {
    if (!isValidKey(draft.key)) return fail(spec, 'keyInvalid', draft.key);
    if (keysOf(spec).has(draft.key)) return fail(spec, 'keyTaken', draft.key);
  }
  const field: Field = compact({
    ...draft,
    key: draft.key ?? uniqueKey(base, keysOf(spec)),
    id: (at?.newId ?? newFieldId)(),
    origin: 'user' as const,
  });
  const bad = checkField(spec, field) ?? checkCond(spec, field, field.showIf);
  if (bad) return bad;
  const fields = [...spec.fields];
  fields.splice(placeIndex(spec, at), 0, field);
  return ok(withFields(spec, fields));
}

export function removeField(spec: FormSpec, id: string): OpResult {
  const target = spec.fields.find((f) => f.id === id);
  if (!target) return fail(spec, 'notFound', id);
  const fields = spec.fields
    .filter((f) => f.id !== id)
    .map((f) => {
      if (f.showIf?.field !== target.key) return f;
      return touched(omitKeys(f, ['showIf']) as Field);
    });
  return ok(withFields(spec, fields));
}

export function moveField(spec: FormSpec, id: string, toIndex: number): OpResult {
  const from = spec.fields.findIndex((f) => f.id === id);
  if (from < 0) return fail(spec, 'notFound', id);
  const to = Math.max(0, Math.min(spec.fields.length - 1, Math.trunc(toIndex)));
  if (to === from) return ok(spec);
  const fields = [...spec.fields];
  const [moved] = fields.splice(from, 1);
  fields.splice(to, 0, moved);
  return ok(withFields(spec, fields));
}

export function moveFieldBy(spec: FormSpec, id: string, delta: number): OpResult {
  const from = spec.fields.findIndex((f) => f.id === id);
  return from < 0 ? fail(spec, 'notFound', id) : moveField(spec, id, from + delta);
}

export function updateField(spec: FormSpec, id: string, patch: FieldPatch): OpResult {
  const index = spec.fields.findIndex((f) => f.id === id);
  if (index < 0) return fail(spec, 'notFound', id);
  const old = spec.fields[index];
  const clean = omitKeys(patch, ['id', 'origin', 'edited', 'kind']);
  const next = compact({ ...old, ...clean }) as Field;
  if (deepEqual(old, next)) return ok(spec);

  const renamed = next.key !== old.key;
  if (renamed) {
    if (!isValidKey(next.key)) return fail(spec, 'keyInvalid', next.key);
    if (keysOf(spec, id).has(next.key)) return fail(spec, 'keyTaken', next.key);
  }
  const bad =
    checkField(spec, next) ??
    (patch.showIf !== undefined ? checkCond(spec, next, next.showIf) : null);
  if (bad) return bad;

  const fields = spec.fields.map((f) => {
    if (f.id === id) return touched(next);
    // Dependents follow a rename; an AI dependent counts as edited so regenerate keeps the new reference.
    if (renamed && f.showIf?.field === old.key)
      return touched({ ...f, showIf: { ...f.showIf, field: next.key } });
    return f;
  });
  if (renamed || patch.showIf !== undefined) {
    const cycle = condCycleKeys(fields);
    if (cycle.length) return fail(spec, 'condCycle', cycle.join(','));
  }
  return ok(withFields(spec, fields));
}

/** Change a field's kind. Props the new kind does not take are dropped; a choice kind needs options. */
export function changeKind(
  spec: FormSpec,
  id: string,
  kind: FieldKind,
  extra?: { options?: FieldOption[] }
): OpResult {
  const index = spec.fields.findIndex((f) => f.id === id);
  if (index < 0) return fail(spec, 'notFound', id);
  const old = spec.fields[index];
  if (old.kind === kind) return ok(spec);

  const allowed = allowedProps(kind);
  const pruned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(old)) if (allowed.includes(k)) pruned[k] = v;
  // A default for one kind is rarely valid for another.
  delete pruned.defaultValue;
  if (old.rules) {
    const rules = allowedRules(kind);
    const kept = Object.fromEntries(
      Object.entries(old.rules).filter(([r]) =>
        (rules as readonly RuleKey[]).includes(r as RuleKey)
      )
    );
    if (Object.keys(kept).length) pruned.rules = kept;
    else delete pruned.rules;
  }
  if (isChoiceKind(kind)) {
    const options = extra?.options ?? old.options;
    if (!options?.length) return fail(spec, 'optionsRequired');
    pruned.options = options;
  }
  const next = touched(compact({ ...pruned, kind } as Field));
  const bad = checkField(spec, next);
  if (bad) return bad;
  return ok(
    withFields(
      spec,
      spec.fields.map((f) => (f.id === id ? next : f))
    )
  );
}

export function duplicateField(spec: FormSpec, id: string, opts?: IdSource): OpResult {
  const source = spec.fields.find((f) => f.id === id);
  if (!source) return fail(spec, 'notFound', id);
  if (spec.fields.length >= FORM_LIMITS.fields) return fail(spec, 'limit');
  const copy = {
    ...omitKeys(source, ['edited']),
    id: (opts?.newId ?? newFieldId)(),
    origin: 'user',
    key: uniqueKey(source.key, keysOf(spec)),
  } as Field;
  const fields = [...spec.fields];
  fields.splice(spec.fields.indexOf(source) + 1, 0, copy);
  return ok(withFields(spec, fields));
}

/**
 * Insert a group of drafts (a field template) as one step. Keys are made unique against the form;
 * a draft's `showIf` that points at another draft follows that draft's new key. All or nothing.
 */
export function applyTemplate(
  spec: FormSpec,
  drafts: readonly FieldDraft[],
  at?: Placement & IdSource
): OpResult {
  if (drafts.length === 0) return ok(spec);
  if (spec.fields.length + drafts.length > FORM_LIMITS.fields) return fail(spec, 'limit');
  const taken = keysOf(spec);
  const renames = new Map<string, string>();
  const keyed = drafts.map((d) => {
    const wanted = d.key ?? keyFromLabel(d.label || d.kind, d.kind);
    const key = uniqueKey(wanted, taken);
    taken.add(key);
    renames.set(wanted, key);
    return { draft: d, key };
  });
  const newId = at?.newId ?? newFieldId;
  const created: Field[] = [];
  for (const { draft, key } of keyed) {
    if (!isValidKey(key)) return fail(spec, 'keyInvalid', key);
    let showIf = draft.showIf;
    if (showIf) {
      const inTemplate = renames.get(showIf.field);
      if (inTemplate !== undefined) showIf = { ...showIf, field: inTemplate };
      else if (!spec.fields.some((f) => f.key === showIf!.field))
        return fail(spec, 'condRefMissing', showIf.field);
    }
    const field: Field = compact({ ...draft, showIf, key, id: newId(), origin: 'user' as const });
    const bad = checkField(spec, field);
    if (bad) return bad;
    created.push(field);
  }
  const fields = [...spec.fields];
  fields.splice(placeIndex(spec, at), 0, ...created);
  if (condCycleKeys(fields).length) return fail(spec, 'condCycle');
  return ok(withFields(spec, fields));
}

/** Form-level settings: title, description, submit label, default columns, and the AI lock. */
export function updateForm(spec: FormSpec, patch: FormPatch): OpResult {
  const { locked, ...head } = patch;
  const next: FormSpec = compact({ ...spec, ...head });
  if (locked !== undefined) next.meta = compact({ ...spec.meta, locked: locked || undefined });
  if (deepEqual(spec, next)) return ok(spec);
  const parsed = FormSpecSchema.safeParse(next);
  if (!parsed.success) return fail(spec, 'invalidForm', parsed.error.issues[0].message);
  return ok(next);
}

/* History: past / present / future with a cap, structural sharing, optional coalescing of typing. */

export const HISTORY_CAP = 50;

export interface FormHistory {
  past: FormSpec[];
  present: FormSpec;
  future: FormSpec[];
  /** Coalesce key of the last commit; same key again replaces `present` instead of adding a step. */
  lastCoalesce?: string;
}

export type HistoryAction =
  | { type: 'commit'; spec: FormSpec; coalesce?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; spec: FormSpec };

export const initHistory = (spec: FormSpec): FormHistory => ({
  past: [],
  present: spec,
  future: [],
});

export function historyReducer(state: FormHistory, action: HistoryAction): FormHistory {
  switch (action.type) {
    case 'commit': {
      if (action.spec === state.present) return state;
      if (action.coalesce !== undefined && action.coalesce === state.lastCoalesce)
        return { ...state, present: action.spec, future: [] };
      const past = [...state.past, state.present].slice(-HISTORY_CAP);
      return { past, present: action.spec, future: [], lastCoalesce: action.coalesce };
    }
    case 'undo': {
      if (state.past.length === 0) return state;
      return {
        past: state.past.slice(0, -1),
        present: state.past[state.past.length - 1],
        future: [state.present, ...state.future],
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      return {
        past: [...state.past, state.present].slice(-HISTORY_CAP),
        present: state.future[0],
        future: state.future.slice(1),
      };
    }
    case 'reset':
      return initHistory(action.spec);
  }
}

export const canUndo = (h: FormHistory): boolean => h.past.length > 0;
export const canRedo = (h: FormHistory): boolean => h.future.length > 0;

/** Run an op against the present spec and commit it when it succeeded and changed something. */
export function applyOp(
  state: FormHistory,
  op: (spec: FormSpec) => OpResult,
  coalesce?: string
): { history: FormHistory; result: OpResult } {
  const result = op(state.present);
  return {
    history: result.ok
      ? historyReducer(state, { type: 'commit', spec: result.spec, coalesce })
      : state,
    result,
  };
}

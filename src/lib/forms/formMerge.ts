import { condCycleKeys } from './formConditions';
import {
  FORM_LIMITS,
  FormSpecSchema,
  newFieldId,
  omitKeys,
  specFromAi,
  type AiTaskForm,
  type Field,
  type FormSpec,
} from './formSpec';

/**
 * Merge an AI result into a stored form (plan 5.5). A pure function: regenerate never
 * touches a field the user wrote or edited, and never changes its position relative to the others.
 *
 * | stored field                       | result                                     |
 * | user field, or AI field `edited`   | kept as written                            |
 * | unedited AI field, key in the AI   | props replaced, id kept                    |
 * | unedited AI field, key not in AI   | removed (unless a kept field depends on it)|
 * | key only in the AI                 | inserted after the field before it in AI   |
 */

export interface MergeOptions {
  newId?: () => string;
  now?: number;
  model?: string;
  contextHash?: string;
  /** Merge into a form the user locked. */
  force?: boolean;
}

export interface MergeSummary {
  added: number;
  updated: number;
  removed: number;
  /** Fields left as the user wrote them. */
  kept: number;
}

export interface MergeResult {
  spec: FormSpec;
  summary: MergeSummary;
  /** Ids, for the review pills on the form canvas. */
  addedIds: string[];
  updatedIds: string[];
  /** Fields that were in the stored form and are gone from the result. */
  removed: Field[];
  /** The stored form was returned unchanged. */
  skipped?: 'locked' | 'invalid';
}

const isProtected = (f: Field) => f.origin === 'user' || f.edited === true;

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const live = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined);
  const ea = live(a);
  const eb = live(b);
  if (ea.length !== eb.length) return false;
  const rec = b as Record<string, unknown>;
  return ea.every(([k, v]) => deepEqual(v, rec[k]));
}

const unchanged = (spec: FormSpec, skipped: 'locked' | 'invalid'): MergeResult => ({
  spec,
  summary: { added: 0, updated: 0, removed: 0, kept: 0 },
  addedIds: [],
  updatedIds: [],
  removed: [],
  skipped,
});

export function mergeForm(
  base: FormSpec | undefined,
  ai: AiTaskForm,
  opts: MergeOptions = {}
): MergeResult {
  const newId = opts.newId ?? newFieldId;
  const stamp = (meta: FormSpec['meta']): FormSpec['meta'] => {
    const next = { ...meta };
    if (opts.now !== undefined) next.generatedAt = opts.now;
    if (opts.model) next.model = opts.model;
    if (opts.contextHash) next.contextHash = opts.contextHash;
    return next;
  };

  if (!base) {
    const spec = specFromAi(ai, {
      newId,
      now: opts.now,
      model: opts.model,
      contextHash: opts.contextHash,
    });
    return {
      spec,
      summary: { added: spec.fields.length, updated: 0, removed: 0, kept: 0 },
      addedIds: spec.fields.map((f) => f.id),
      updatedIds: [],
      removed: [],
    };
  }
  if (base.meta.locked && !opts.force) return unchanged(base, 'locked');

  const aiKeys = new Set(ai.fields.map((f) => f.key));
  const protectedKeys = new Set(base.fields.filter(isProtected).map((f) => f.key));
  // An unedited AI field a kept field's condition reads from stays, even if the AI dropped it.
  const needed = new Set(
    base.fields.filter((f) => isProtected(f) && f.showIf).map((f) => f.showIf!.field)
  );

  const removed: Field[] = [];
  const list: Field[] = [];
  for (const f of base.fields) {
    if (isProtected(f) || aiKeys.has(f.key) || needed.has(f.key)) list.push(f);
    else removed.push(f);
  }

  const addedIds: string[] = [];
  const updatedIds: string[] = [];
  let anchor: string | undefined;
  const room = Math.max(0, FORM_LIMITS.fields - list.length);
  let inserted = 0;
  for (const incoming of ai.fields) {
    const at = list.findIndex((f) => f.key === incoming.key);
    if (at >= 0) {
      const current = list[at];
      anchor = current.id;
      if (isProtected(current)) continue;
      const next: Field = { ...incoming, id: current.id, origin: 'ai' };
      if (!deepEqual(current, next)) {
        list[at] = next;
        updatedIds.push(current.id);
      }
      continue;
    }
    if (protectedKeys.has(incoming.key) || inserted >= room) continue;
    const field: Field = { ...incoming, id: newId(), origin: 'ai' };
    const pos = anchor === undefined ? 0 : list.findIndex((f) => f.id === anchor) + 1;
    list.splice(pos, 0, field);
    addedIds.push(field.id);
    inserted++;
    anchor = field.id;
  }

  // A condition cycle can appear between kept fields and new ones: cut it on a field the AI wrote.
  for (let guard = 0; guard < list.length; guard++) {
    const cycle = new Set(condCycleKeys(list));
    if (cycle.size === 0) break;
    const victim = list.findIndex((f) => cycle.has(f.key) && f.showIf && !isProtected(f));
    if (victim < 0) break;
    list[victim] = omitKeys(list[victim], ['showIf']) as Field;
  }

  const spec: FormSpec = { ...base, fields: list, meta: stamp(base.meta) };
  if (!FormSpecSchema.safeParse(spec).success) return unchanged(base, 'invalid');

  return {
    spec,
    summary: {
      added: addedIds.length,
      updated: updatedIds.length,
      removed: removed.length,
      kept: list.filter(isProtected).length,
    },
    addedIds,
    updatedIds,
    removed,
  };
}

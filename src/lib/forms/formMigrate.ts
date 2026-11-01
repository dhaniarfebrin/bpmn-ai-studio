import {
  FORM_SCHEMA_VERSION,
  FieldSchema,
  FormHeadSchema,
  allowedProps,
  isChoiceKind,
  newFieldId,
  omitKeys,
  FIELD_KINDS,
  type FieldKind,
  type FormSpec,
} from './formSpec';

/**
 * Read a stored form of any version. Versions upgrade one step at a time through `MIGRATIONS`.
 * A record from a NEWER version is neither read nor written (the `hasNewerKey` pattern), so an old
 * build never destroys what a newer build saved. Invalid parts of a current-version form are dropped, not fatal.
 */

type Raw = Record<string, unknown>;
export type Migration = (raw: Raw) => Raw;

/** `MIGRATIONS[n]` upgrades a version n form to version n + 1. Empty while v1 is the only version. */
export const MIGRATIONS: Record<number, Migration> = {};

export type MigrateResult =
  | { status: 'ok'; spec: FormSpec; dropped: number }
  | { status: 'newer'; version: number }
  | { status: 'invalid'; reason: string };

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fields of a current-version form: repair what is cheap, drop what is not, keep ids and keys unique. */
function sanitizeFields(rawFields: unknown): { fields: FormSpec['fields']; dropped: number } {
  const fields: FormSpec['fields'] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();
  let dropped = 0;
  for (const item of Array.isArray(rawFields) ? rawFields : []) {
    if (!isObj(item)) {
      dropped++;
      continue;
    }
    let candidate: Raw = { ...item };
    if (typeof candidate.id !== 'string' || candidate.id === '' || ids.has(candidate.id))
      candidate.id = newFieldId();
    if (candidate.origin !== 'ai' && candidate.origin !== 'user') candidate.origin = 'user';
    // Props the kind does not take are stripped, so a form saved by a looser build still loads.
    if ((FIELD_KINDS as readonly string[]).includes(candidate.kind as string)) {
      const allowed = allowedProps(candidate.kind as FieldKind);
      candidate = Object.fromEntries(
        Object.entries(candidate).filter(([k]) => allowed.includes(k))
      );
      if (
        isChoiceKind(candidate.kind as FieldKind) &&
        Array.isArray(candidate.options) &&
        candidate.options.length === 0
      )
        delete candidate.options;
    }
    const parsed = FieldSchema.safeParse(candidate);
    if (!parsed.success || keys.has(parsed.data.key)) {
      dropped++;
      continue;
    }
    ids.add(parsed.data.id);
    keys.add(parsed.data.key);
    fields.push(parsed.data);
  }
  return { fields, dropped };
}

/** Form-level props, each kept only if valid: a bad `title` must not lose the whole form. */
function sanitizeHead(raw: Raw): Raw | null {
  let head: Raw = {};
  for (const k of [
    'schemaVersion',
    'taskId',
    'title',
    'description',
    'submitLabel',
    'columns',
    'meta',
  ])
    if (raw[k] !== undefined) head[k] = raw[k];
  if (!isObj(head.meta)) head.meta = {};
  for (let attempt = 0; attempt < 8; attempt++) {
    const parsed = FormHeadSchema.safeParse(head);
    if (parsed.success) return parsed.data;
    const next = { ...head };
    let changed = false;
    for (const issue of parsed.error.issues) {
      const [prop, sub] = issue.path;
      if (prop === 'schemaVersion' || prop === 'taskId' || typeof prop !== 'string') return null;
      if (prop === 'meta' && typeof sub === 'string' && isObj(next.meta)) {
        next.meta = omitKeys(next.meta, [sub]);
      } else delete next[prop];
      changed = true;
    }
    if (!changed) return null;
    head = next;
  }
  return null;
}

export type ChainResult =
  | { status: 'ok'; raw: Raw }
  | { status: 'newer'; version: number }
  | { status: 'invalid'; reason: string };

/** Run the migration steps from the form's version up to `current`, one at a time. */
export function runMigrations(
  raw: unknown,
  migrations: Record<number, Migration> = MIGRATIONS,
  current = FORM_SCHEMA_VERSION
): ChainResult {
  if (!isObj(raw)) return { status: 'invalid', reason: 'not an object' };
  const found = raw.schemaVersion;
  if (typeof found !== 'number' || !Number.isInteger(found) || found < 1)
    return { status: 'invalid', reason: 'missing or bad schemaVersion' };
  if (found > current) return { status: 'newer', version: found };

  let data: Raw = raw;
  for (let version = found; version < current; version++) {
    const step = migrations[version];
    if (!step) return { status: 'invalid', reason: `no migration from version ${version}` };
    try {
      data = { ...step(data), schemaVersion: version + 1 };
    } catch {
      return { status: 'invalid', reason: `migration from version ${version} failed` };
    }
  }
  return { status: 'ok', raw: data };
}

export function migrateFormSpec(raw: unknown): MigrateResult {
  const chain = runMigrations(raw);
  if (chain.status !== 'ok') return chain;
  const head = sanitizeHead(chain.raw);
  if (!head) return { status: 'invalid', reason: 'bad taskId' };
  const { fields, dropped } = sanitizeFields(chain.raw.fields);
  return { status: 'ok', spec: { ...(head as Omit<FormSpec, 'fields'>), fields }, dropped };
}

export interface MigratedForms {
  forms: Record<string, FormSpec>;
  /** Task ids whose record is from a newer version; keep their raw record untouched. */
  newer: string[];
  /** Task ids whose record could not be read. */
  invalid: string[];
}

/** Sidecar record: `taskId -> FormSpec`. The map key is the authority for `taskId`. */
export function migrateForms(raw: unknown): MigratedForms {
  const out: MigratedForms = { forms: {}, newer: [], invalid: [] };
  if (!isObj(raw)) return out;
  for (const [taskId, value] of Object.entries(raw)) {
    const result = migrateFormSpec(isObj(value) ? { ...value, taskId } : value);
    if (result.status === 'ok') out.forms[taskId] = result.spec;
    else if (result.status === 'newer') out.newer.push(taskId);
    else out.invalid.push(taskId);
  }
  return out;
}

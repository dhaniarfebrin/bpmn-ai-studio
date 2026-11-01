import { FORMS_KEY_V1, hasNewerKey } from '../storageSchema';
import type { StoragePort } from '../storagePort';
import { migrateForms } from './formMigrate';
import type { FormSpec } from './formSpec';

/**
 * Pure read/serialize of the forms sidecar of one diagram (`bpmn-studio.forms.v1[@diagramId]`).
 * No workspace import, so workspace.ts can use it for backups without an import cycle.
 *
 * Record: `{ version: 1, savedAt, forms: { [taskId]: FormSpec }, names: { [taskId]: lastKnownTaskName } }`.
 * The map key is the User Task id. `names` lets a form find its task again when the id changes.
 */
export const FORMS_RECORD_VERSION = 1;

export type FormsState = {
  forms: Record<string, FormSpec>;
  /** Last known name of the task each form belongs to; used to re-attach an orphan. */
  names: Record<string, string>;
  /** Raw entries of a form from a newer build or one that cannot be read: written back untouched. */
  kept: Record<string, unknown>;
};

export type FormsRead = FormsState & {
  /** The record is from a newer build: show nothing, write nothing. */
  newer: boolean;
  /** Task ids whose entry is from a newer version of the form schema. */
  newerForms: string[];
};

export const emptyForms = (): FormsState => ({ forms: {}, names: {}, kept: {} });

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Forms of a parsed record's `forms` and `names` members. Used by storage reads, snapshots and backup import. */
export function formsFromParts(rawForms: unknown, rawNames: unknown): FormsRead {
  const migrated = migrateForms(rawForms);
  const names: Record<string, string> = {};
  if (isObj(rawNames))
    for (const [id, name] of Object.entries(rawNames))
      if (typeof name === 'string' && id in migrated.forms) names[id] = name;
  const kept: Record<string, unknown> = {};
  if (isObj(rawForms))
    for (const id of [...migrated.newer, ...migrated.invalid]) kept[id] = rawForms[id];
  return { forms: migrated.forms, names, kept, newer: false, newerForms: migrated.newer };
}

export function readFormsRecord(port: StoragePort, scopedKey: string): FormsRead {
  const empty: FormsRead = { ...emptyForms(), newer: false, newerForms: [] };
  if (hasNewerKey(port, FORMS_KEY_V1, scopedKey)) return { ...empty, newer: true };
  const raw = port.get(scopedKey);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; forms?: unknown; names?: unknown };
    if (typeof parsed.version === 'number' && parsed.version > FORMS_RECORD_VERSION)
      return { ...empty, newer: true };
    if (parsed.version !== FORMS_RECORD_VERSION) return empty;
    return formsFromParts(parsed.forms, parsed.names);
  } catch {
    return empty;
  }
}

export function serializeFormsRecord(state: FormsState, savedAt: string): string {
  return JSON.stringify({
    version: FORMS_RECORD_VERSION,
    savedAt,
    forms: { ...state.kept, ...state.forms },
    names: state.names,
  });
}

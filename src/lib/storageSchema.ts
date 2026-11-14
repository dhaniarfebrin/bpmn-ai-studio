import { migrateOwnedFields } from './migrateOwnedFields';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import type { StoragePort } from './storagePort';

// Storage schema versions.
// v1: bpmn-studio.richGraph.v1 / graphSnapshots.v1, written by v0.3.x.
// v2: bpmn-studio.richGraph.v2 / graphSnapshots.v2. The only version this build writes. Any v1 record
//     is moved to v2 once at load (migrateGraphV1 / migrateSnapshotsV1) and its v1 key is then removed,
//     so a rollback to v0.3.x finds an empty workspace.
// A record whose version, or whose key version, is above what this build knows is never read, written
// or removed.
// Forms (User Task sidecar, src/lib/forms/formRecord.ts) start at v1 under their own keys; they are not
// part of the graph record, so no graph path can drop them. Decisions (DMN XML + engine target,
// src/lib/dmn/dmnRecord.ts) follow the same rule under their own keys, and so does the requirements
// document sidecar (id registry, edits, applied AI items; src/lib/reqdoc/reqdocRecord.ts).
export const GRAPH_KEY_V1 = 'bpmn-studio.richGraph.v1';
export const GRAPH_KEY_V2 = 'bpmn-studio.richGraph.v2';
export const SNAPSHOT_KEY_V1 = 'bpmn-studio.graphSnapshots.v1';
export const SNAPSHOT_KEY_V2 = 'bpmn-studio.graphSnapshots.v2';
export const FORMS_KEY_V1 = 'bpmn-studio.forms.v1';
export const FORM_SNAPSHOT_KEY_V1 = 'bpmn-studio.formSnapshots.v1';
export const DMN_KEY_V1 = 'bpmn-studio.dmn.v1';
export const DMN_SNAPSHOT_KEY_V1 = 'bpmn-studio.dmnSnapshots.v1';
export const REQDOC_KEY_V1 = 'bpmn-studio.reqdoc.v1';
// Cloud sync state of one diagram (cloud id, last known rev, dirty flag; src/lib/cloud/syncState.ts).
export const SYNC_KEY_V1 = 'bpmn-studio.sync.v1';
export const SCHEMA_VERSION = 2;

// `migrated`: the graph differs from what was stored, because it was saved before the standard fields
// were first-class (see migrateOwnedFields).
type GraphRecord = { savedAt: string; graph: RichGraphType; migrated: boolean };
type Parsed = 'absent' | 'newer' | 'unreadable' | GraphRecord;

function parseGraphRecord(raw: string | null, known: number): Parsed {
  if (!raw) return 'absent';
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; savedAt?: unknown; graph?: unknown };
    if (typeof parsed.version === 'number' && parsed.version > known) return 'newer';
    if (parsed.version !== known) return 'unreadable';
    const graph = RichGraph.safeParse(parsed.graph);
    if (!graph.success) return 'unreadable';
    const migrated = migrateOwnedFields(graph.data);
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      graph: migrated,
      migrated: migrated !== graph.data,
    };
  } catch {
    return 'unreadable';
  }
}

/** A key of the same base and diagram scope at a higher version exists: a newer build owns that data. */
export function hasNewerKey(port: StoragePort, baseKey: string, scopedKey: string): boolean {
  const base = /^(.*)\.v(\d+)$/.exec(baseKey);
  if (!base) return false;
  const suffix = scopedKey.slice(baseKey.length);
  return port.keys().some((key) => {
    const match = /^(.*)\.v(\d+)(@.*)?$/.exec(key);
    return !!match && match[1] === base[1] && Number(match[2]) > Number(base[2]) && (match[3] ?? '') === suffix;
  });
}

export type GraphRead = {
  graph: RichGraphType | null;
  savedAt: string | null;
  /** The diagram was written by a newer build: show nothing, write nothing. */
  newer: boolean;
  /** The v2 record held a graph in the older shape; `graph` is the migrated one and the record is not yet rewritten. */
  migrated?: true;
};

/**
 * Reads v2; a graph saved before the standard fields were first-class comes back migrated. A v1 record
 * is read only while it still exists next to a missing or unreadable v2, that is
 * when its migration could not be written; it is never preferred over a readable v2. `scope` maps a
 * base key to the key of one diagram.
 */
export function readGraph(port: StoragePort, scope: (base: string) => string): GraphRead {
  const key2 = scope(GRAPH_KEY_V2);
  const empty: GraphRead = { graph: null, savedAt: null, newer: false };
  if (hasNewerKey(port, GRAPH_KEY_V2, key2)) return { ...empty, newer: true };
  const v2 = parseGraphRecord(port.get(key2), 2);
  if (v2 === 'newer') return { ...empty, newer: true };
  const found = typeof v2 === 'object' ? v2 : parseGraphRecord(port.get(scope(GRAPH_KEY_V1)), 1);
  return typeof found === 'object'
    ? { graph: found.graph, savedAt: found.savedAt, newer: false, ...(found === v2 && found.migrated ? { migrated: true as const } : {}) }
    : empty;
}

/** Writes v2 only. Throws when the store refuses it (quota). */
export function writeGraph(port: StoragePort, scope: (base: string) => string, graph: RichGraphType, savedAt: string): void {
  port.set(scope(GRAPH_KEY_V2), JSON.stringify({ version: SCHEMA_VERSION, savedAt, graph }));
}

/**
 * What happened to a v1 record of one diagram:
 * - none: no v1 record.
 * - migrated: written to v2 and read back, v1 removed.
 * - v2-won: v2 already held a readable record; v1 removed without being read.
 * - failed: the v2 write was refused (quota); v1 kept.
 * - unreadable: v1 cannot be parsed or is from a newer build; kept untouched.
 * - blocked: v2 is unreadable or from a newer build; v1 kept untouched.
 */
export type MigrationStatus = 'none' | 'migrated' | 'v2-won' | 'failed' | 'unreadable' | 'blocked';

/** Moves one diagram's v1 graph to v2. v1 is removed only after v2 is written and read back. */
export function migrateGraphV1(port: StoragePort, scope: (base: string) => string): MigrationStatus {
  const key1 = scope(GRAPH_KEY_V1);
  const raw = port.get(key1);
  if (raw === null) return 'none';
  const key2 = scope(GRAPH_KEY_V2);
  if (hasNewerKey(port, GRAPH_KEY_V2, key2)) return 'blocked';
  const v2 = parseGraphRecord(port.get(key2), 2);
  if (v2 === 'newer' || v2 === 'unreadable') return 'blocked';
  if (v2 !== 'absent') {
    port.remove(key1);
    return 'v2-won';
  }
  const v1 = parseGraphRecord(raw, 1);
  if (typeof v1 !== 'object') return 'unreadable';
  const payload = JSON.stringify({ version: SCHEMA_VERSION, savedAt: v1.savedAt, graph: v1.graph });
  try {
    port.set(key2, payload);
    if (port.get(key2) !== payload) throw new Error('not stored');
  } catch {
    return 'failed';
  }
  port.remove(key1);
  return 'migrated';
}

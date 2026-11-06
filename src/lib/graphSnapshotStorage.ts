import { migrateOwnedFields } from './migrateOwnedFields';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import { getStoragePort, type StoragePort } from './storagePort';
import { SCHEMA_VERSION, SNAPSHOT_KEY_V1, SNAPSHOT_KEY_V2, hasNewerKey, type MigrationStatus } from './storageSchema';
import { isTabStale, scopedKey } from './workspace';

const MAX_SNAPSHOTS = 5;

export type GraphSnapshot = {
  // 1 for a snapshot migrated from the v1 key; every new one is 2.
  version: 1 | 2;
  id: string;
  savedAt: string;
  label: string;
  xml: string;
  graph: RichGraphType;
  // Whether the user had arranged this canvas by hand; absent in snapshots saved before the flag.
  arranged?: boolean;
  // The canvas was empty: `xml` is the blank canvas and `graph` a placeholder that restoring ignores.
  empty?: true;
};

type Persisted = {
  version: number;
  snapshots: GraphSnapshot[];
};

function isSnapshot(value: unknown): value is GraphSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<GraphSnapshot>;
  return (
    (candidate.version === 1 || candidate.version === 2) &&
    typeof candidate.id === 'string' &&
    typeof candidate.savedAt === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.xml === 'string' &&
    candidate.xml.length > 0 &&
    RichGraph.safeParse(candidate.graph).success
  );
}

// A newer build owns the snapshots: show none, write none, remove nothing.
function snapshotsAreNewer(port: StoragePort): boolean {
  const key = scopedKey(SNAPSHOT_KEY_V2);
  if (hasNewerKey(port, SNAPSHOT_KEY_V2, key)) return true;
  // Only the head of the record is looked at: the list can be megabytes.
  const version = /^\s*\{\s*"version"\s*:\s*(\d+)/.exec(port.get(key)?.slice(0, 64) ?? '')?.[1];
  return version !== undefined && Number(version) > SCHEMA_VERSION;
}

// `migrated`: some snapshot graph was saved before the standard fields were first-class and is returned migrated.
type RecordState = 'absent' | 'unreadable' | 'newer' | { entries: GraphSnapshot[]; allValid: boolean; migrated: boolean };

function recordState(raw: string | null, known: number): RecordState {
  if (!raw) return 'absent';
  try {
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    if (typeof parsed.version === 'number' && parsed.version > known) return 'newer';
    if (parsed.version !== known || !Array.isArray(parsed.snapshots)) return 'unreadable';
    let migrated = false;
    const entries = parsed.snapshots.filter(isSnapshot).map((snapshot) => {
      const graph = migrateOwnedFields(snapshot.graph);
      if (graph === snapshot.graph) return snapshot;
      migrated = true;
      return { ...snapshot, graph };
    });
    return { entries: entries.slice(-MAX_SNAPSHOTS), allValid: entries.length === parsed.snapshots.length, migrated };
  } catch {
    return 'unreadable';
  }
}

// v2 first. A v1 record is read only while it still exists because its migration could not be written.
function readSnapshots(): GraphSnapshot[] {
  const port = getStoragePort();
  if (!port || snapshotsAreNewer(port)) return [];
  const key2 = scopedKey(SNAPSHOT_KEY_V2);
  const v2 = recordState(port.get(key2), SCHEMA_VERSION);
  if (typeof v2 === 'object') {
    // Rewrite migrated graphs once so the next read finds them in the new shape.
    if (v2.migrated && v2.allValid) writeSnapshots(v2.entries);
    return v2.entries;
  }
  // A corrupt v2 is scratch and dropped; v1 is never removed here.
  if (v2 === 'unreadable') port.remove(key2);
  const v1 = recordState(port.get(scopedKey(SNAPSHOT_KEY_V1)), 1);
  return typeof v1 === 'object' ? v1.entries : [];
}

/**
 * Moves one diagram's v1 snapshots to v2 and removes v1 once v2 is written and read back. A v1 record
 * with an entry that cannot be parsed is left untouched (status `unreadable`). See MigrationStatus.
 */
export function migrateSnapshotsV1(port: StoragePort, scope: (base: string) => string): MigrationStatus {
  const key1 = scope(SNAPSHOT_KEY_V1);
  const raw = port.get(key1);
  if (raw === null) return 'none';
  const key2 = scope(SNAPSHOT_KEY_V2);
  if (hasNewerKey(port, SNAPSHOT_KEY_V2, key2)) return 'blocked';
  const v2 = recordState(port.get(key2), SCHEMA_VERSION);
  if (v2 === 'newer' || v2 === 'unreadable') return 'blocked';
  if (v2 !== 'absent') {
    port.remove(key1);
    return 'v2-won';
  }
  const v1 = recordState(raw, 1);
  if (typeof v1 !== 'object' || !v1.allValid) return 'unreadable';
  const payload = JSON.stringify({ version: SCHEMA_VERSION, snapshots: v1.entries });
  try {
    port.set(key2, payload);
    if (port.get(key2) !== payload) throw new Error('not stored');
  } catch {
    return 'failed';
  }
  port.remove(key1);
  return 'migrated';
}

function writeSnapshots(snapshots: GraphSnapshot[]): void {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return;

  const key = scopedKey(SNAPSHOT_KEY_V2);
  try {
    port.set(key, JSON.stringify({ version: SCHEMA_VERSION, snapshots }));
  } catch {
    // A full local store should not block editing. Keep the newest snapshot and
    // retry once; if that fails, history is simply unavailable.
    try {
      port.set(key, JSON.stringify({ version: SCHEMA_VERSION, snapshots: snapshots.slice(-1) }));
    } catch {
      // ignore
    }
  }
}

export function countGraphSnapshots(): number {
  return readSnapshots().length;
}

export function getLatestGraphSnapshot(): GraphSnapshot | null {
  return readSnapshots().at(-1) ?? null;
}

export function pushGraphSnapshot(input: {
  graph: RichGraphType;
  xml: string;
  label?: string;
  arranged?: boolean;
  empty?: true;
}): number {
  const snapshots = readSnapshots();
  const latest = snapshots.at(-1);

  // Avoid duplicate snapshots when the same state is pushed twice.
  if (
    latest &&
    latest.xml === input.xml &&
    latest.graph.meta.updatedAt === input.graph.meta.updatedAt
  ) {
    return snapshots.length;
  }

  const snapshot: GraphSnapshot = {
    version: SCHEMA_VERSION,
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    label: input.label ?? '',
    xml: input.xml,
    graph: input.graph,
    ...(input.arranged === undefined ? {} : { arranged: input.arranged }),
    ...(input.empty ? { empty: true as const } : {}),
  };

  snapshots.push(snapshot);
  if (snapshots.length > MAX_SNAPSHOTS) snapshots.splice(0, snapshots.length - MAX_SNAPSHOTS);
  writeSnapshots(snapshots);
  return readSnapshots().length;
}

export function removeLatestGraphSnapshot(): number {
  const snapshots = readSnapshots();
  snapshots.pop();
  writeSnapshots(snapshots);
  return readSnapshots().length;
}

export function clearGraphSnapshots(): void {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return;
  port.remove(scopedKey(SNAPSHOT_KEY_V2));
  port.remove(scopedKey(SNAPSHOT_KEY_V1));
}

export const GRAPH_SNAPSHOT_STORAGE_KEY = SNAPSHOT_KEY_V1;
export const GRAPH_SNAPSHOT_STORAGE_KEY_V2 = SNAPSHOT_KEY_V2;

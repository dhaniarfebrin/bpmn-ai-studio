import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import { getStoragePort, type StoragePort } from './storagePort';
import { SCHEMA_VERSION, SNAPSHOT_KEY_V1, SNAPSHOT_KEY_V2, hasNewerKey } from './storageSchema';
import { isTabStale, scopedKey } from './workspace';

const MAX_SNAPSHOTS = 5;

export type GraphSnapshot = {
  // 1 for a snapshot read from the v1 key; every new one is 2.
  version: 1 | 2;
  id: string;
  savedAt: string;
  label: string;
  xml: string;
  graph: RichGraphType;
  // Whether the user had arranged this canvas by hand; absent in snapshots saved before the flag.
  arranged?: boolean;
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

function readKey(port: StoragePort, key: string, known: number, dropWhenCorrupt: boolean): GraphSnapshot[] | null {
  const raw = port.get(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    if (parsed.version !== known || !Array.isArray(parsed.snapshots)) throw new Error('unreadable');
    return parsed.snapshots.filter(isSnapshot).slice(-MAX_SNAPSHOTS);
  } catch {
    // v1 stays untouched for a rollback; only the v2 scratch copy is dropped.
    if (dropWhenCorrupt) port.remove(key);
    return null;
  }
}

// v2 first; v1 only while v2 does not exist, so the history of a v0.3.x session carries over.
function readSnapshots(): GraphSnapshot[] {
  const port = getStoragePort();
  if (!port || snapshotsAreNewer(port)) return [];
  return (
    readKey(port, scopedKey(SNAPSHOT_KEY_V2), SCHEMA_VERSION, true) ??
    readKey(port, scopedKey(SNAPSHOT_KEY_V1), 1, false) ??
    []
  );
}

// Snapshots are v2 only, never mirrored to v1: they hold the XML five times and doubling them would
// eat the quota. A v0.3.x build after a rollback sees the v1 history from before the upgrade.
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

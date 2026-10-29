import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import { isTabStale, scopedKey } from './workspace';

const STORAGE_KEY = 'bpmn-studio.graphSnapshots.v1';
const MAX_SNAPSHOTS = 5;

export type GraphSnapshot = {
  version: 1;
  id: string;
  savedAt: string;
  label: string;
  xml: string;
  graph: RichGraphType;
  // Whether the user had arranged this canvas by hand; absent in snapshots saved before the flag.
  arranged?: boolean;
};

type Persisted = {
  version: 1;
  snapshots: GraphSnapshot[];
};

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isSnapshot(value: unknown): value is GraphSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<GraphSnapshot>;
  return (
    candidate.version === 1 &&
    typeof candidate.id === 'string' &&
    typeof candidate.savedAt === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.xml === 'string' &&
    candidate.xml.length > 0 &&
    RichGraph.safeParse(candidate.graph).success
  );
}

function readSnapshots(): GraphSnapshot[] {
  const storage = getStorage();
  if (!storage) return [];

  const raw = storage.getItem(scopedKey(STORAGE_KEY));
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    if (parsed.version !== 1 || !Array.isArray(parsed.snapshots)) {
      storage.removeItem(scopedKey(STORAGE_KEY));
      return [];
    }
    const snapshots = parsed.snapshots.filter(isSnapshot).slice(-MAX_SNAPSHOTS);
    return snapshots;
  } catch {
    storage.removeItem(scopedKey(STORAGE_KEY));
    return [];
  }
}

function writeSnapshots(snapshots: GraphSnapshot[]): void {
  const storage = getStorage();
  if (!storage || isTabStale()) return;

  const payload: Persisted = { version: 1, snapshots };
  try {
    storage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(payload));
  } catch {
    // A full local store should not block editing. Keep the newest snapshot and
    // retry once; if that fails, history is simply unavailable.
    try {
      storage.setItem(scopedKey(STORAGE_KEY), JSON.stringify({ version: 1, snapshots: snapshots.slice(-1) }));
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
    version: 1,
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
  if (isTabStale()) return;
  getStorage()?.removeItem(scopedKey(STORAGE_KEY));
}

export const GRAPH_SNAPSHOT_STORAGE_KEY = STORAGE_KEY;

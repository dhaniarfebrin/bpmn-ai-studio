import { getStoragePort } from '../storagePort';
import { SYNC_KEY_V1 } from '../storageSchema';
import { listDiagrams, scopedKey } from '../workspace';

/** What the sync knows about one local diagram. Stored per diagram under SYNC_KEY_V1 (cleared with the diagram). */
export interface DiagramSync {
  /** The server-side client id. Not the local id: the default diagram has the same local id on every device. */
  cloudId: string;
  /** The rev the server held when this device last saw it; 0 before the first upload. */
  rev: number;
  dirty: boolean;
}

export const META_KEY = 'bpmn-studio.sync.meta.v1';
export const DELETES_KEY = 'bpmn-studio.sync.deletes.v1';

/** Every key a sync pass reads: sync records, meta, deletes (bpmn-studio.sync.*) and the workspace index in both layouts (bpmn-studio.workspace*). */
export const SYNC_REFRESH_PREFIXES = ['bpmn-studio.sync.', 'bpmn-studio.workspace'] as const;

function readJson(key: string): unknown {
  try {
    const raw = getStoragePort()?.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    getStoragePort()?.set(key, JSON.stringify(value));
  } catch {
    // Storage full: the state is rebuilt by the next pull; a diagram is at worst uploaded again as new.
  }
}

export function readDiagramSync(localId: string): DiagramSync | null {
  const v = readJson(scopedKey(SYNC_KEY_V1, localId)) as Partial<DiagramSync> | null;
  if (!v || typeof v.cloudId !== 'string' || typeof v.rev !== 'number' || !Number.isInteger(v.rev) || v.rev < 0) return null;
  return { cloudId: v.cloudId, rev: v.rev, dirty: v.dirty === true };
}

export function writeDiagramSync(localId: string, state: DiagramSync): void {
  writeJson(scopedKey(SYNC_KEY_V1, localId), state);
}

export function clearDiagramSync(localId: string): void {
  getStoragePort()?.remove(scopedKey(SYNC_KEY_V1, localId));
}

export interface SyncMeta {
  /** The account the states belong to. */
  account: string;
  /** The server cursor of the last complete pull. */
  cursor: string | null;
}

export function readSyncMeta(): SyncMeta | null {
  const v = readJson(META_KEY) as Partial<SyncMeta> | null;
  if (!v || typeof v.account !== 'string') return null;
  return { account: v.account, cursor: typeof v.cursor === 'string' ? v.cursor : null };
}

export function writeSyncMeta(meta: SyncMeta): void {
  writeJson(META_KEY, meta);
}

/** Cloud ids of diagrams deleted here that the server still holds. */
export function readPendingDeletes(): string[] {
  const v = readJson(DELETES_KEY);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function writePendingDeletes(ids: string[]): void {
  if (ids.length === 0) getStoragePort()?.remove(DELETES_KEY);
  else writeJson(DELETES_KEY, ids);
}

/** Forgets everything the sync knew (another account signed in): the local diagrams are then uploaded as new. */
export function clearAllSyncState(): void {
  for (const d of listDiagrams()) clearDiagramSync(d.id);
  getStoragePort()?.remove(META_KEY);
  getStoragePort()?.remove(DELETES_KEY);
}

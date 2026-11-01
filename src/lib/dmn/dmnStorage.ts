import type { ExecutionTarget } from '../bpmnModdle';
import { getStoragePort, type StoragePort } from '../storagePort';
import { DMN_KEY_V1, DMN_SNAPSHOT_KEY_V1, hasNewerKey } from '../storageSchema';
import { isTabStale, scopedKey, touchDiagram } from '../workspace';
import {
  MAX_DMN_SNAPSHOT_CHARS,
  MAX_DMN_XML_CHARS,
  readDmnRecord,
  serializeDmnRecord,
  type DmnRecord,
} from './dmnRecord';

/**
 * The decisions of the open diagram, stored apart from the graph (`bpmn-studio.dmn.v1@<diagramId>`) as one
 * DMN XML document plus the engine target it was written for. The record is the truth for decisions: no
 * graph path touches it. See dmnRecord.ts for the shape and the size caps.
 */

const MAX_SNAPSHOTS = 5;

const dmnKey = () => scopedKey(DMN_KEY_V1);
const snapshotKey = () => scopedKey(DMN_SNAPSHOT_KEY_V1);

/** A newer build owns the decisions of this diagram: this build neither shows nor writes them. */
export function isDmnWriteBlocked(): boolean {
  const port = getStoragePort();
  return !!port && readDmnRecord(port, dmnKey()).newer;
}

export function loadDmn(): DmnRecord | null {
  const port = getStoragePort();
  return port ? readDmnRecord(port, dmnKey()).record : null;
}

/** The stored engine target, for a diagram that has decisions but no process; null when there are none. */
export function loadDmnTarget(): ExecutionTarget | null {
  return loadDmn()?.target ?? null;
}

function canWrite(port: StoragePort | null): port is StoragePort {
  return !!port && !isTabStale() && !readDmnRecord(port, dmnKey()).newer;
}

/**
 * Persists the document and counts as an edit of the diagram. False when refused: quota, stale tab, newer
 * build, or a document over MAX_DMN_XML_CHARS (the stored one is left as it was).
 */
export function saveDmn(xml: string, target: ExecutionTarget): boolean {
  const port = getStoragePort();
  if (!canWrite(port) || !xml || xml.length > MAX_DMN_XML_CHARS) return false;
  try {
    port.set(dmnKey(), serializeDmnRecord(xml, target, new Date().toISOString()));
  } catch {
    return false;
  }
  touchDiagram();
  return true;
}

export function clearDmn(): void {
  const port = getStoragePort();
  if (!canWrite(port)) return;
  port.remove(dmnKey());
}

// --- Snapshots: the document as it was before an AI change, so "Undo AI change" can restore it. ---

export type DmnSnapshot = { label: string; xml: string; at: string };

function snapshotsAreNewer(port: StoragePort): boolean {
  const key = snapshotKey();
  if (hasNewerKey(port, DMN_SNAPSHOT_KEY_V1, key)) return true;
  // Only the head: the record can be large.
  const version = /^\s*\{\s*"version"\s*:\s*(\d+)/.exec(port.get(key)?.slice(0, 64) ?? '')?.[1];
  return version !== undefined && Number(version) > 1;
}

function readSnapshots(): DmnSnapshot[] {
  const port = getStoragePort();
  if (!port || snapshotsAreNewer(port)) return [];
  try {
    const parsed = JSON.parse(port.get(snapshotKey()) ?? 'null') as { version?: unknown; snapshots?: unknown } | null;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.snapshots)) return [];
    const out: DmnSnapshot[] = [];
    for (const item of parsed.snapshots as Record<string, unknown>[]) {
      if (typeof item?.xml !== 'string' || !item.xml || typeof item.at !== 'string') continue;
      out.push({ label: typeof item.label === 'string' ? item.label : '', xml: item.xml, at: item.at });
    }
    return out.slice(-MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

/** Newest kept first until the char budget is spent; a snapshot alone over the budget is never kept. */
function withinBudget(snapshots: DmnSnapshot[]): DmnSnapshot[] {
  const kept: DmnSnapshot[] = [];
  let used = 0;
  for (const snap of [...snapshots].reverse()) {
    used += snap.xml.length;
    if (used > MAX_DMN_SNAPSHOT_CHARS) break;
    kept.unshift(snap);
  }
  return kept.slice(-MAX_SNAPSHOTS);
}

function writeSnapshots(snapshots: DmnSnapshot[]): boolean {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return false;
  const key = snapshotKey();
  if (snapshots.length === 0) {
    port.remove(key);
    return true;
  }
  const write = (list: DmnSnapshot[]) => port.set(key, JSON.stringify({ version: 1, snapshots: list }));
  try {
    write(snapshots);
    return true;
  } catch {
    // A full store must not block editing: keep the newest snapshot and retry once.
    try {
      write(snapshots.slice(-1));
      return true;
    } catch {
      return false;
    }
  }
}

export function countDmnSnapshots(): number {
  return readSnapshots().length;
}

export function getLatestDmnSnapshot(): DmnSnapshot | null {
  return readSnapshots().at(-1) ?? null;
}

/**
 * Saves the current document (max 5 kept, oldest dropped, MAX_DMN_SNAPSHOT_CHARS in total). Does nothing
 * when there is no document or it equals the latest snapshot. Returns how many snapshots are stored.
 */
export function pushDmnSnapshot(label = ''): number {
  const snapshots = readSnapshots();
  const current = loadDmn();
  if (!current) return snapshots.length;
  if (snapshots.at(-1)?.xml === current.xml) return snapshots.length;
  snapshots.push({ label, xml: current.xml, at: new Date().toISOString() });
  writeSnapshots(withinBudget(snapshots));
  return readSnapshots().length;
}

/**
 * "Undo AI change": puts the latest snapshot back as the document and drops it. The engine target stays
 * the current one (it follows the process, not the snapshot). Returns the restored XML, or null when there
 * is no snapshot or the write was refused (the snapshot is then kept).
 */
export function undoToDmnSnapshot(): string | null {
  const snapshots = readSnapshots();
  const latest = snapshots.pop();
  if (!latest) return null;
  const target = loadDmn()?.target ?? 'none';
  if (!saveDmn(latest.xml, target)) return null;
  writeSnapshots(snapshots);
  return latest.xml;
}

export function clearDmnSnapshots(): void {
  const port = getStoragePort();
  if (!port || isTabStale() || snapshotsAreNewer(port)) return;
  port.remove(snapshotKey());
}

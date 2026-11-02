import { getStoragePort, type StoragePort } from '../storagePort';
import { REQDOC_KEY_V1 } from '../storageSchema';
import { isTabStale, scopedKey, touchDiagram } from '../workspace';
import {
  MAX_REQDOC_CHARS,
  emptyReqdoc,
  readReqdocRecord,
  serializeReqdocRecord,
  type ReqdocState,
} from './reqdocRecord';

/**
 * What the requirements document keeps of the open diagram, apart from the graph (`bpmn-studio.reqdoc.v1@<diagramId>`):
 * the id registry, per-section edits, applied AI items and cover fields. The document body is derived on
 * every open and never stored. See reqdocRecord.ts for the shape and the size caps.
 */

const reqdocKey = () => scopedKey(REQDOC_KEY_V1);

/** A newer build owns the document data of this diagram: this build neither shows nor writes it. */
export function isReqdocWriteBlocked(): boolean {
  const port = getStoragePort();
  return !!port && readReqdocRecord(port, reqdocKey()).newer;
}

/** The stored state; an empty one when there is none, it cannot be read, or a newer build wrote it. */
export function loadReqdoc(): ReqdocState {
  const port = getStoragePort();
  return port ? readReqdocRecord(port, reqdocKey()).state : emptyReqdoc();
}

function canWrite(port: StoragePort | null): port is StoragePort {
  return !!port && !isTabStale() && !readReqdocRecord(port, reqdocKey()).newer;
}

/**
 * Persists the state and counts as an edit of the diagram. False when refused: quota, stale tab, newer
 * build, or a record over MAX_REQDOC_CHARS (the stored one is left as it was).
 */
export function saveReqdoc(state: ReqdocState): boolean {
  const port = getStoragePort();
  if (!canWrite(port)) return false;
  const payload = serializeReqdocRecord(state, new Date().toISOString());
  if (payload.length > MAX_REQDOC_CHARS) return false;
  try {
    port.set(reqdocKey(), payload);
  } catch {
    return false;
  }
  touchDiagram();
  return true;
}

export function clearReqdoc(): void {
  const port = getStoragePort();
  if (!canWrite(port)) return;
  port.remove(reqdocKey());
}

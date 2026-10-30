import { EDIT_HISTORY_CAP, type RichGraph as RichGraphType, type RichGraphEditEntry } from './richGraphSchema';
import { getStoragePort } from './storagePort';
import { GRAPH_KEY_V1, GRAPH_KEY_V2, hasNewerKey, readGraph, writeGraph } from './storageSchema';
import { migrateStorageV1 } from './storageMigrate';
import { isTabStale, scopedKey, touchDiagram } from './workspace';

// Diagrams (by v2 key) a newer build wrote: this build shows nothing for them and never writes.
const newerKeys = new Set<string>();

/**
 * Moves any v1 data to v2 first (storageMigrate, every diagram), then reads v2. A diagram from a newer
 * build loads as null and locks writes. A graph in the v0.4.0 shape is migrated to the first-class
 * standard fields (migrateOwnedFields) and saved back.
 */
export function loadRichGraph(): RichGraphType | null {
  const port = getStoragePort();
  if (!port) return null;
  migrateStorageV1();
  const key = scopedKey(GRAPH_KEY_V2);
  const read = readGraph(port, scopedKey);
  if (read.newer) newerKeys.add(key);
  else newerKeys.delete(key);
  // Rewrite a migrated graph once, under the same savedAt, so the next load finds it in the new shape.
  if (read.migrated && read.graph && !isTabStale()) {
    try {
      writeGraph(port, scopedKey, read.graph, read.savedAt ?? '');
    } catch {
      // The migrated graph is still shown; it is migrated again at the next load.
    }
  }
  return read.graph;
}

/** True when a newer build wrote this diagram; saving or clearing it would destroy that data. */
export function isRichGraphWriteBlocked(): boolean {
  const port = getStoragePort();
  const key = scopedKey(GRAPH_KEY_V2);
  return newerKeys.has(key) || (!!port && hasNewerKey(port, GRAPH_KEY_V2, key));
}

export function saveRichGraph(graph: RichGraphType): boolean {
  const port = getStoragePort();
  if (!port || isTabStale() || isRichGraphWriteBlocked()) return false;
  try {
    writeGraph(port, scopedKey, graph, new Date().toISOString());
    touchDiagram();
    return true;
  } catch {
    return false;
  }
}

// An explicit reset removes v1 too: one left after a refused migration would bring the old diagram back.
export function clearRichGraph(): void {
  const port = getStoragePort();
  if (!port || isTabStale() || isRichGraphWriteBlocked()) return;
  port.remove(scopedKey(GRAPH_KEY_V2));
  port.remove(scopedKey(GRAPH_KEY_V1));
}

export function capEditHistory(entries: RichGraphEditEntry[]): RichGraphEditEntry[] {
  if (entries.length <= EDIT_HISTORY_CAP) return entries;
  return entries.slice(entries.length - EDIT_HISTORY_CAP);
}

export function appendEditEntry(graph: RichGraphType, entry: RichGraphEditEntry): RichGraphType {
  const history = capEditHistory([...graph.meta.editHistory, entry]);
  return {
    ...graph,
    meta: { ...graph.meta, editHistory: history, updatedAt: entry.timestamp },
  };
}

export const RICH_GRAPH_STORAGE_KEY = GRAPH_KEY_V1;
export const RICH_GRAPH_STORAGE_KEY_V2 = GRAPH_KEY_V2;

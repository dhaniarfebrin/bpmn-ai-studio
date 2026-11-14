import { SYNC_KEY_V1 } from './storageSchema';
import {
  SCOPED_BASE_KEYS,
  WORKSPACE_STORAGE_KEY,
  getActiveDiagramId,
  getPageDiagramId,
  listDiagrams,
  markTabStale,
  scopedKey,
} from './workspace';

/**
 * Calls onChange when ANOTHER tab changes this tab's diagram. The `storage` event never fires in
 * the writing tab, so this tab's own saves never trigger it. The diagram id is the page's
 * frozen one (switching diagrams reloads the page). A change also marks the tab stale, which stops its
 * persistent writes and aborts its in-flight request.
 * The workspace index is also rewritten by `touchDiagram` for any diagram, so it only counts when
 * this tab's entry was deleted, or another tab made a different diagram active (this
 * tab would then write to that diagram's keys).
 */
export function watchOtherTabs(onChange: () => void): () => void {
  const id = getPageDiagramId();
  // The sync state is bookkeeping, not content: another tab's sync run must not make this tab stale.
  const keys = new Set(SCOPED_BASE_KEYS.filter((base) => base !== SYNC_KEY_V1).map((base) => scopedKey(base, id)));

  const stale = () => {
    markTabStale();
    onChange();
  };
  const handler = (event: StorageEvent) => {
    if (event.key === null || keys.has(event.key)) return stale();
    if (event.key !== WORKSPACE_STORAGE_KEY) return;
    if (!listDiagrams().some((d) => d.id === id) || getActiveDiagramId() !== id) stale();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

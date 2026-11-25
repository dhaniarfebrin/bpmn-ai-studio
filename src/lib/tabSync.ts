import { SYNC_KEY_V1 } from './storageSchema';
import { subscribeStorageChange } from './storage/storageEvents';
import {
  SCOPED_BASE_KEYS,
  getActiveDiagramId,
  getPageDiagramId,
  listDiagrams,
  markTabStale,
  scopedKey,
  workspaceIndexKeysOf,
} from './workspace';

/**
 * Calls onChange when ANOTHER tab changes this tab's diagram. Both sources are watched: the `storage` event
 * (localStorage adapter) and the change bus of the IndexedDB port. Neither fires in the writing tab, so this
 * tab's own saves never trigger it. The diagram id is the page's
 * frozen one (switching diagrams reloads the page). A change also marks the tab stale, which stops its
 * persistent writes and aborts its in-flight request.
 * The workspace index (the legacy key, or the active key and this diagram's entry) is also rewritten by `touchDiagram` for any diagram, so it only counts when
 * this tab's entry was deleted, or another tab made a different diagram active (this
 * tab would then write to that diagram's keys).
 */
export function watchOtherTabs(onChange: () => void): () => void {
  const id = getPageDiagramId();
  // The sync state is bookkeeping, not content: another tab's sync run must not make this tab stale.
  const keys = new Set(SCOPED_BASE_KEYS.filter((base) => base !== SYNC_KEY_V1).map((base) => scopedKey(base, id)));

  const indexKeys = new Set(workspaceIndexKeysOf(id));

  const stale = () => {
    markTabStale();
    onChange();
  };
  // True when the change makes this tab stale.
  const check = (key: string | null): boolean => {
    if (key === null || keys.has(key)) return true;
    if (!indexKeys.has(key)) return false;
    return !listDiagrams().some((d) => d.id === id) || getActiveDiagramId() !== id;
  };
  const onStorage = (event: StorageEvent) => {
    if (check(event.key)) stale();
  };
  // The IndexedDB port: key names arrive over the channel after the cache adopted them.
  const stopPort = subscribeStorageChange((changed) => {
    if (changed.some(check)) stale();
  });
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    stopPort();
  };
}

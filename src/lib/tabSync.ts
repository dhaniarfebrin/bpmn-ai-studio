import {
  SCOPED_BASE_KEYS,
  WORKSPACE_STORAGE_KEY,
  getActiveDiagramId,
  listDiagrams,
  scopedKey,
} from './workspace';

/**
 * Calls onChange when ANOTHER tab changes this tab's diagram. The `storage` event never fires in
 * the writing tab, so this tab's own saves never trigger it. The diagram id is captured once:
 * switching diagrams reloads the page.
 * The workspace index is also rewritten by `touchDiagram` for any diagram, so it only counts when
 * this tab's entry was deleted or renamed, or another tab made a different diagram active (this
 * tab would then write to that diagram's keys).
 */
export function watchOtherTabs(onChange: () => void): () => void {
  const id = getActiveDiagramId();
  const keys = new Set(SCOPED_BASE_KEYS.map((base) => scopedKey(base, id)));
  const name = listDiagrams().find((d) => d.id === id)?.name;

  const handler = (event: StorageEvent) => {
    if (event.key === null || keys.has(event.key)) return onChange();
    if (event.key !== WORKSPACE_STORAGE_KEY) return;
    const entry = listDiagrams().find((d) => d.id === id);
    if (!entry || entry.name !== name || getActiveDiagramId() !== id) onChange();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

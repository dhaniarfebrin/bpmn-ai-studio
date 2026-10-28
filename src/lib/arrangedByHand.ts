import { getPageDiagramId, isTabStale, scopedKey } from './workspace';

// Per-diagram flag: the user changed the canvas by hand, so the positions on it are theirs.
// Kept in workspace.ts SCOPED_BASE_KEYS so deleting a diagram and backups cover it.
export const ARRANGED_STORAGE_KEY = 'bpmn-studio.arranged.v1';

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function isArrangedByHand(diagramId: string = getPageDiagramId()): boolean {
  try {
    return getStorage()?.getItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId)) === '1';
  } catch {
    return false;
  }
}

export function markArrangedByHand(diagramId: string = getPageDiagramId()): void {
  if (isTabStale()) return;
  try {
    getStorage()?.setItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId), '1');
  } catch {
    // Without the flag an edit lays the diagram out afresh; nothing else breaks.
  }
}

export function clearArrangedByHand(diagramId: string = getPageDiagramId()): void {
  if (isTabStale()) return;
  try {
    getStorage()?.removeItem(scopedKey(ARRANGED_STORAGE_KEY, diagramId));
  } catch {
    // Same as above.
  }
}

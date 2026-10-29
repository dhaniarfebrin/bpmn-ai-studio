import { markArrangedByHand, shapeBoundsDiffer } from './arrangedByHand';
import { getPageDiagramId, isTabStale, scopedKey } from './workspace';

const STORAGE_KEY = 'bpmn-studio.canvasDraft.v1';

type CanvasDraft = {
  version: 1;
  baseUpdatedAt: string;
  savedAt: string;
  xml: string;
};

// XML last written by the app. A canvas owner (bpmn-js) fires change events for
// programmatic imports too; those must not become manual drafts.
let lastProgrammaticXml: string | null = null;
// Renders in flight. Their change events start draft saves before the rendered
// XML can be marked, so saves that finish meanwhile must not write.
let programmaticRenders = 0;
const resetListeners = new Set<() => void>();

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function markProgrammaticCanvasXml(xml: string | null): void {
  lastProgrammaticXml = xml;
}

export async function runProgrammaticRender<T>(render: () => Promise<T>): Promise<T> {
  programmaticRenders++;
  try {
    return await render();
  } finally {
    programmaticRenders--;
  }
}

/**
 * Persists the live canvas only when it differs from the last app-written XML.
 * Returns true when a draft was written. The canvas passes the diagram id it
 * mounted with, so a flush during a diagram switch cannot hit the new diagram.
 */
export function saveCanvasDraftIfManual(
  xml: string,
  baseUpdatedAt: string,
  diagramId: string = getPageDiagramId(),
): boolean {
  if (!xml || programmaticRenders > 0 || xml === lastProgrammaticXml || isTabStale()) return false;
  // The canvas differs from what the app wrote. Its positions are the user's only when a shape moved,
  // was resized or was added; a rename, a property edit or a delete leaves the arrangement the app's.
  if (shapeBoundsDiffer(lastProgrammaticXml, xml)) markArrangedByHand(diagramId);
  const storage = getStorage();
  if (!storage) return false;

  const draft: CanvasDraft = {
    version: 1,
    baseUpdatedAt,
    savedAt: new Date().toISOString(),
    xml,
  };

  try {
    storage.setItem(scopedKey(STORAGE_KEY, diagramId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the draft only when it belongs to the current RichGraph revision.
 * A stale draft is removed so an old manual canvas cannot overwrite a new edit.
 */
export function loadCanvasDraft(baseUpdatedAt: string): string | null {
  const storage = getStorage();
  if (!storage) return null;

  const raw = storage.getItem(scopedKey(STORAGE_KEY));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<CanvasDraft>;
    if (
      parsed.version !== 1 ||
      parsed.baseUpdatedAt !== baseUpdatedAt ||
      typeof parsed.xml !== 'string' ||
      !parsed.xml
    ) {
      storage.removeItem(scopedKey(STORAGE_KEY));
      return null;
    }
    return parsed.xml;
  } catch {
    storage.removeItem(scopedKey(STORAGE_KEY));
    return null;
  }
}

export function clearCanvasDraft(): void {
  if (!isTabStale()) getStorage()?.removeItem(scopedKey(STORAGE_KEY));
  for (const listener of resetListeners) listener();
}

/** Notifies the canvas owner when a programmatic replacement clears the draft. */
export function onCanvasDraftCleared(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => resetListeners.delete(listener);
}

export const CANVAS_DRAFT_STORAGE_KEY = STORAGE_KEY;

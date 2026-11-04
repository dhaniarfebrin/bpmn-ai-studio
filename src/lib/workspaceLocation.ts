import { scopedKey } from './workspace';

/** Where the user was, kept per tab so a refresh reopens the same workspace. Not a persisted setting. */
export type WorkspaceLocation =
  | { workspace: 'canvas' }
  | { workspace: 'decisions' }
  | { workspace: 'doc' }
  | { workspace: 'forms'; taskId: string; view?: 'edit' | 'preview' };

const LOCATION_KEY = 'bpmn-studio.location.v1';

export function saveLocation(rec: WorkspaceLocation): void {
  try {
    sessionStorage.setItem(scopedKey(LOCATION_KEY), JSON.stringify(rec));
  } catch {
    // Blocked storage: the workspace is simply not remembered.
  }
}

export function loadLocation(): WorkspaceLocation | null {
  try {
    const raw = sessionStorage.getItem(scopedKey(LOCATION_KEY));
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return null;
    const { workspace, taskId, view } = data as Record<string, unknown>;
    if (workspace === 'canvas' || workspace === 'decisions' || workspace === 'doc') return { workspace };
    if (workspace === 'forms' && typeof taskId === 'string' && taskId !== '') {
      return view === 'edit' || view === 'preview' ? { workspace, taskId, view } : { workspace, taskId };
    }
    return null;
  } catch {
    return null;
  }
}

import { RichGraph, EDIT_HISTORY_CAP, type RichGraph as RichGraphType, type RichGraphEditEntry } from './richGraphSchema';
import { isTabStale, scopedKey, touchDiagram } from './workspace';

const STORAGE_KEY = 'bpmn-studio.richGraph.v1';

type Persisted = {
  version: 1;
  savedAt: string;
  graph: RichGraphType;
};

export function loadRichGraph(): RichGraphType | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(scopedKey(STORAGE_KEY));
  if (!raw) return null;
  try {
    const parsed: Persisted = JSON.parse(raw);
    if (parsed.version !== 1) return null;
    return RichGraph.parse(parsed.graph);
  } catch {
    return null;
  }
}

export function saveRichGraph(graph: RichGraphType): boolean {
  if (typeof localStorage === 'undefined' || isTabStale()) return false;
  const payload: Persisted = {
    version: 1,
    savedAt: new Date().toISOString(),
    graph,
  };
  try {
    localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(payload));
    touchDiagram();
    return true;
  } catch {
    return false;
  }
}

export function clearRichGraph(): void {
  if (typeof localStorage === 'undefined' || isTabStale()) return;
  localStorage.removeItem(scopedKey(STORAGE_KEY));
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

export const RICH_GRAPH_STORAGE_KEY = STORAGE_KEY;

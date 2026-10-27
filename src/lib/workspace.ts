// ponytail: per-diagram localStorage keys; move to IndexedDB when quota warnings appear in diagnostics
export interface DiagramEntry {
  id: string;
  name: string;
  updatedAt: string;
}

export const DEFAULT_DIAGRAM_ID = 'default';
export const WORKSPACE_STORAGE_KEY = 'bpmn-studio.workspace.v1';
export const SCOPED_BASE_KEYS = [
  'bpmn-studio.richGraph.v1',
  'bpmn-studio.chat.v1',
  'bpmn-studio.graphSnapshots.v1',
  'bpmn-studio.canvasDraft.v1',
];

const DEFAULT_NAME = 'Untitled diagram';

type Persisted = { version: 1; activeId: string; diagrams: DiagramEntry[] };

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function isEntry(value: unknown): value is DiagramEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<DiagramEntry>;
  return typeof v.id === 'string' && typeof v.name === 'string' && typeof v.updatedAt === 'string';
}

function read(): Persisted {
  const fallback: Persisted = {
    version: 1,
    activeId: DEFAULT_DIAGRAM_ID,
    diagrams: [{ id: DEFAULT_DIAGRAM_ID, name: DEFAULT_NAME, updatedAt: new Date(0).toISOString() }],
  };
  try {
    const raw = getStorage()?.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    if (parsed.version !== 1 || !Array.isArray(parsed.diagrams)) return fallback;
    const diagrams = parsed.diagrams.filter(isEntry);
    if (diagrams.length === 0) return fallback;
    const activeId = diagrams.some((d) => d.id === parsed.activeId) ? (parsed.activeId as string) : diagrams[0].id;
    return { version: 1, activeId, diagrams };
  } catch {
    return fallback;
  }
}

function write(state: Persisted): void {
  try {
    getStorage()?.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked; the workspace falls back to the default diagram.
  }
}

export function listDiagrams(): DiagramEntry[] {
  return read().diagrams;
}

export function getActiveDiagramId(): string {
  return read().activeId;
}

export function getActiveDiagramName(): string {
  const { activeId, diagrams } = read();
  return diagrams.find((d) => d.id === activeId)?.name ?? DEFAULT_NAME;
}

export function scopedKey(baseKey: string, id: string = getActiveDiagramId()): string {
  return id === DEFAULT_DIAGRAM_ID ? baseKey : `${baseKey}@${id}`;
}

export function setActiveDiagramId(id: string): void {
  const state = read();
  if (state.diagrams.some((d) => d.id === id)) write({ ...state, activeId: id });
}

export function createDiagram(name: string): DiagramEntry {
  const state = read();
  const entry: DiagramEntry = {
    id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || DEFAULT_NAME,
    updatedAt: new Date().toISOString(),
  };
  write({ ...state, diagrams: [...state.diagrams, entry] });
  return entry;
}

export function renameDiagram(id: string, name: string): void {
  const state = read();
  const trimmed = name.trim();
  if (!trimmed) return;
  write({ ...state, diagrams: state.diagrams.map((d) => (d.id === id ? { ...d, name: trimmed } : d)) });
}

export function deleteDiagram(id: string): void {
  const state = read();
  if (!state.diagrams.some((d) => d.id === id)) return;
  if (state.diagrams.length <= 1) throw new Error('Cannot delete the last diagram.');
  const diagrams = state.diagrams.filter((d) => d.id !== id);
  for (const base of SCOPED_BASE_KEYS) getStorage()?.removeItem(scopedKey(base, id));
  write({ ...state, diagrams, activeId: state.activeId === id ? diagrams[0].id : state.activeId });
}

export function touchDiagram(id?: string): void {
  const state = read();
  const target = id ?? state.activeId;
  const updatedAt = new Date().toISOString();
  write({ ...state, diagrams: state.diagrams.map((d) => (d.id === target ? { ...d, updatedAt } : d)) });
}

export function diagramFileName(ext: string): string {
  const slug = getActiveDiagramName()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'diagram'}.${ext}`;
}

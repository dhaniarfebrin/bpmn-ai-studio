import { RichGraph } from './richGraphSchema';
import { t } from '../i18n';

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
  'bpmn-studio.arranged.v1',
];

// Resolved when a name is created or shown, so the default follows the language then.
const defaultName = () => t('workspace.defaultName');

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
    diagrams: [{ id: DEFAULT_DIAGRAM_ID, name: defaultName(), updatedAt: new Date(0).toISOString() }],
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

function tryWrite(state: Persisted): boolean {
  try {
    getStorage()?.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    // Storage full or blocked; the workspace falls back to the default diagram.
    return false;
  }
}

function write(state: Persisted): void {
  tryWrite(state);
}

export function listDiagrams(): DiagramEntry[] {
  return read().diagrams;
}

export function getActiveDiagramId(): string {
  return read().activeId;
}

// The diagram this page shows, captured on first use. Another tab can change the shared
// active id at any time; a switch always reloads the page, so this id stays exact.
let pageDiagramId: string | null = null;

export function getPageDiagramId(): string {
  return (pageDiagramId ??= read().activeId);
}

let tabStale = false;
const staleListeners = new Set<() => void>();

/** Another tab took over this tab's diagram: persistent writers stop until the page reloads. */
export function markTabStale(): void {
  if (tabStale) return;
  tabStale = true;
  for (const listener of staleListeners) listener();
}

export function isTabStale(): boolean {
  return tabStale;
}

/** Lets in-flight work (an AI request) abort when the tab turns stale. */
export function onTabStale(listener: () => void): () => void {
  staleListeners.add(listener);
  return () => staleListeners.delete(listener);
}

/** Test seam: forget the captured diagram id and the stale flag. */
export function resetPageState(): void {
  pageDiagramId = null;
  tabStale = false;
  staleListeners.clear();
}

export function getActiveDiagramName(): string {
  const { diagrams } = read();
  return diagrams.find((d) => d.id === getPageDiagramId())?.name ?? defaultName();
}

export function scopedKey(baseKey: string, id: string = getPageDiagramId()): string {
  return id === DEFAULT_DIAGRAM_ID ? baseKey : `${baseKey}@${id}`;
}

export function setActiveDiagramId(id: string): void {
  const state = read();
  if (state.diagrams.some((d) => d.id === id)) write({ ...state, activeId: id });
}

function newEntry(name: string): DiagramEntry {
  return {
    id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || defaultName(),
    updatedAt: new Date().toISOString(),
  };
}

export function createDiagram(name: string): DiagramEntry {
  const state = read();
  const entry = newEntry(name);
  if (!tryWrite({ ...state, diagrams: [...state.diagrams, entry] })) throw new Error(t('errors.storageFull'));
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
  if (state.diagrams.length <= 1) throw new Error(t('workspace.cannotDeleteLast'));
  const diagrams = state.diagrams.filter((d) => d.id !== id);
  for (const base of SCOPED_BASE_KEYS) getStorage()?.removeItem(scopedKey(base, id));
  write({ ...state, diagrams, activeId: state.activeId === id ? diagrams[0].id : state.activeId });
}

export function touchDiagram(id?: string): void {
  const state = read();
  const target = id ?? getPageDiagramId();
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

const BACKUP_APP = 'bpmn-ai-studio';
const GRAPH_KEY = SCOPED_BASE_KEYS[0];
const CHAT_KEY = SCOPED_BASE_KEYS[1];
const DRAFT_KEY = SCOPED_BASE_KEYS[3];
const ARRANGED_KEY = SCOPED_BASE_KEYS[4];

function readJson(key: string): unknown {
  try {
    const raw = getStorage()?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Backups carry graph, chat, the manual canvas draft (only when it belongs to the saved graph
// revision, as at boot). Importing a kept draft also sets the "arranged by hand" flag; the flag is not
// exported on its own. Snapshots are per-session scratch.
export function exportWorkspace(): string {
  const diagrams = listDiagrams().map((d) => {
    const saved = readJson(scopedKey(GRAPH_KEY, d.id)) as { graph?: { meta?: { updatedAt?: unknown } } } | null;
    const chat = readJson(scopedKey(CHAT_KEY, d.id));
    const draft = readJson(scopedKey(DRAFT_KEY, d.id)) as { baseUpdatedAt?: unknown; xml?: unknown } | null;
    const canvasXml =
      typeof draft?.xml === 'string' && draft.xml && draft.baseUpdatedAt === saved?.graph?.meta?.updatedAt
        ? draft.xml
        : undefined;
    return { name: d.name, richGraph: saved?.graph ?? null, chat: Array.isArray(chat) ? chat : [], canvasXml };
  });
  return JSON.stringify({ app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), diagrams });
}

// Same shape check as chatHistoryStorage.ts (not imported: it imports this module).
function isChatMessage(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { role, display, payload } = value as Record<string, unknown>;
  return (role === 'user' || role === 'assistant') && typeof display === 'string' && typeof payload === 'string';
}

const MAX_IMPORT_CHAT = 50; // matches MAX_CHAT_MESSAGES in chatHistoryStorage.ts
const MAX_NAME_LENGTH = 80;
const MAX_IMPORT_XML = 2_000_000; // chars; a larger draft is dropped, the graph still imports

/**
 * Adds each usable backup entry as a new diagram; never overwrites. An entry with a null graph
 * is kept only when it has chat. Entries with an invalid graph or no usable data are skipped.
 * Throws if storage runs out mid-import; diagrams already added stay.
 */
export function importWorkspace(json: string): { imported: number; skipped: number } {
  let data: { app?: unknown; version?: unknown; diagrams?: unknown };
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(t('workspace.notBackup'));
  }
  if (!data || data.app !== BACKUP_APP || data.version !== 1 || !Array.isArray(data.diagrams)) {
    throw new Error(t('workspace.notBackup'));
  }
  const storage = getStorage();
  let imported = 0;
  let skipped = 0;
  for (const item of data.diagrams as unknown[]) {
    const { name, richGraph, chat, canvasXml } = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const graph = richGraph == null ? null : RichGraph.safeParse(richGraph);
    const messages = (Array.isArray(chat) ? chat.filter(isChatMessage) : []).slice(-MAX_IMPORT_CHAT);
    if ((graph && !graph.success) || (!graph && messages.length === 0)) {
      skipped++;
      continue;
    }
    const baseName = (typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LENGTH) : '') || defaultName();
    const entry = newEntry(`${baseName} (imported)`);
    const keys = [
      scopedKey(GRAPH_KEY, entry.id),
      scopedKey(CHAT_KEY, entry.id),
      scopedKey(DRAFT_KEY, entry.id),
      scopedKey(ARRANGED_KEY, entry.id),
    ];
    let ok = !!storage;
    try {
      if (graph?.success) {
        storage?.setItem(
          keys[0],
          JSON.stringify({ version: 1, savedAt: new Date().toISOString(), graph: graph.data }),
        );
      }
      storage?.setItem(keys[1], JSON.stringify(messages));
      if (graph?.success && typeof canvasXml === 'string' && canvasXml && canvasXml.length <= MAX_IMPORT_XML) {
        const now = new Date().toISOString();
        const draft = { version: 1, baseUpdatedAt: graph.data.meta.updatedAt, savedAt: now, xml: canvasXml };
        storage?.setItem(keys[2], JSON.stringify(draft));
      }
      // The flag only means something next to the draft that holds the positions: boot draws a
      // fresh layout without one. So a kept draft sets it, and a bare `arranged` in a backup does not.
      if (storage?.getItem(keys[2])) storage.setItem(keys[3], '1');
    } catch {
      ok = false;
    }
    // Register last, so a failed write never leaves an entry without its data.
    if (ok) {
      const state = read();
      ok = tryWrite({ ...state, diagrams: [...state.diagrams, entry] });
    }
    if (!ok) {
      for (const key of keys) {
        try {
          storage?.removeItem(key);
        } catch {
          // Nothing more to clean up.
        }
      }
      throw new Error(t('workspace.storageFullImport', { n: imported }));
    }
    imported++;
  }
  return { imported, skipped };
}

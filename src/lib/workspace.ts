import { MAX_DMN_XML_CHARS, isExecutionTarget, looksLikeDmnXml, readDmnRecord, serializeDmnRecord } from './dmn/dmnRecord';
import { emptyForms, formsFromParts, readFormsRecord, serializeFormsRecord } from './forms/formRecord';
import { graphTarget } from './graphTarget';
import { migrateOwnedFields } from './migrateOwnedFields';
import { importedReqdocOf, isReqdocEmpty, readReqdocRecord, serializeReqdocRecord } from './reqdoc/reqdocRecord';
import { RichGraph } from './richGraphSchema';
import { getStoragePort } from './storagePort';
import {
  DMN_KEY_V1,
  DMN_SNAPSHOT_KEY_V1,
  FORMS_KEY_V1,
  FORM_SNAPSHOT_KEY_V1,
  GRAPH_KEY_V1,
  GRAPH_KEY_V2,
  REQDOC_KEY_V1,
  SNAPSHOT_KEY_V1,
  SNAPSHOT_KEY_V2,
  readGraph,
  writeGraph,
} from './storageSchema';
import { t } from '../i18n';

// ponytail: per-diagram localStorage keys; move to IndexedDB when quota warnings appear in diagnostics
export interface DiagramEntry {
  id: string;
  name: string;
  updatedAt: string;
}

export const DEFAULT_DIAGRAM_ID = 'default';
export const WORKSPACE_STORAGE_KEY = 'bpmn-studio.workspace.v1';
// Every key a diagram owns: tabSync watches them and deleting a diagram removes them. Append only (the
// backup code reads some by position), and register a new storage version here when it is introduced.
export const SCOPED_BASE_KEYS = [
  GRAPH_KEY_V1,
  'bpmn-studio.chat.v1',
  SNAPSHOT_KEY_V1,
  'bpmn-studio.canvasDraft.v1',
  'bpmn-studio.arranged.v1',
  GRAPH_KEY_V2,
  SNAPSHOT_KEY_V2,
  FORMS_KEY_V1,
  FORM_SNAPSHOT_KEY_V1,
  DMN_KEY_V1,
  DMN_SNAPSHOT_KEY_V1,
  REQDOC_KEY_V1,
];

// Resolved when a name is created or shown, so the default follows the language then.
const defaultName = () => t('workspace.defaultName');

type Persisted = { version: 1; activeId: string; diagrams: DiagramEntry[] };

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
    const raw = getStoragePort()?.get(WORKSPACE_STORAGE_KEY);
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
    getStoragePort()?.set(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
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
  for (const base of SCOPED_BASE_KEYS) getStoragePort()?.remove(scopedKey(base, id));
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
// Export is always version 2 (a v0.3.x app rejects it, which beats importing the diagram with its v2
// data silently stripped). Import also takes version 1, whose graphs are written to v2.
const BACKUP_VERSION_V1 = 1;
const BACKUP_VERSION_V2 = 2;
const CHAT_KEY = SCOPED_BASE_KEYS[1];
const DRAFT_KEY = SCOPED_BASE_KEYS[3];
const ARRANGED_KEY = SCOPED_BASE_KEYS[4];

function readJson(key: string): unknown {
  try {
    const raw = getStoragePort()?.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Backups carry graph, chat, the User Task forms (optional `forms` member; an importer without form
// support ignores it), the decisions (optional `dmn` member `{ version, xml, target }`, same rule), the requirements
// document sidecar (optional `reqdoc` member `{ version, registry, sections, meta, notes?, nfrValues? }`, same rule), the manual canvas draft (only when it belongs to the saved graph
// revision, as at boot). Importing a kept draft also sets the "arranged by hand" flag; the flag is not
// exported on its own. Snapshots (graph, form and DMN) are per-session scratch. Throws when a diagram was written by a newer
// build, so a backup never silently leaves it out.
export function exportWorkspace(): string {
  const port = getStoragePort();
  const diagrams = listDiagrams().map((d) => {
    const read = port ? readGraph(port, (base) => scopedKey(base, d.id)) : null;
    if (read?.newer) throw new Error(t('storage.newerVersion'));
    const graph = read?.graph ?? null;
    const chat = readJson(scopedKey(CHAT_KEY, d.id));
    const draft = readJson(scopedKey(DRAFT_KEY, d.id)) as { baseUpdatedAt?: unknown; xml?: unknown } | null;
    const canvasXml =
      typeof draft?.xml === 'string' && draft.xml && draft.baseUpdatedAt === graph?.meta.updatedAt
        ? draft.xml
        : undefined;
    const stored = port ? readFormsRecord(port, scopedKey(FORMS_KEY_V1, d.id)) : null;
    // A form a newer build wrote cannot be written out by this build: refuse, like a newer graph.
    if (stored && (stored.newer || stored.newerForms.length > 0)) throw new Error(t('storage.newerVersion'));
    const forms = stored && Object.keys(stored.forms).length > 0 ? { version: 1, forms: stored.forms, names: stored.names } : undefined;
    const storedDmn = port ? readDmnRecord(port, scopedKey(DMN_KEY_V1, d.id)) : null;
    if (storedDmn?.newer) throw new Error(t('storage.newerVersion'));
    const dmn = storedDmn?.record
      ? { version: 1, xml: storedDmn.record.xml, target: storedDmn.record.target }
      : undefined;
    const storedReqdoc = port ? readReqdocRecord(port, scopedKey(REQDOC_KEY_V1, d.id)) : null;
    if (storedReqdoc?.newer) throw new Error(t('storage.newerVersion'));
    const reqdoc =
      storedReqdoc && !isReqdocEmpty(storedReqdoc.state)
        ? { version: 1, registry: storedReqdoc.state.registry, sections: storedReqdoc.state.sections, meta: storedReqdoc.state.meta, ...(storedReqdoc.state.notes ? { notes: storedReqdoc.state.notes } : {}), ...(storedReqdoc.state.nfrValues ? { nfrValues: storedReqdoc.state.nfrValues } : {}) }
        : undefined;
    return { name: d.name, richGraph: graph, chat: Array.isArray(chat) ? chat : [], canvasXml, forms, dmn, reqdoc };
  });
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION_V2, exportedAt: new Date().toISOString(), diagrams });
}

// Same shape check as chatHistoryStorage.ts (not imported: it imports this module).
function isChatMessage(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { role, display, payload } = value as Record<string, unknown>;
  return (role === 'user' || role === 'assistant') && typeof display === 'string' && typeof payload === 'string';
}

const MAX_IMPORT_FORMS = 2_000_000; // chars of one diagram's forms; a larger set is dropped, the graph still imports
// The `forms` member of a backup entry, checked like a stored record: unreadable or newer forms are dropped.
function importedFormsOf(value: unknown) {
  if (typeof value !== 'object' || value === null) return emptyForms();
  const { version, forms, names } = value as Record<string, unknown>;
  if (version !== 1 || JSON.stringify(forms ?? null).length > MAX_IMPORT_FORMS) return emptyForms();
  const read = formsFromParts(forms, names);
  return { forms: read.forms, names: read.names, kept: {} };
}

const MAX_IMPORT_CHAT = 50; // matches MAX_CHAT_MESSAGES in chatHistoryStorage.ts
const MAX_NAME_LENGTH = 80;

// The `dmn` member of a backup entry: usable only at version 1, as a DMN document within the size cap. Its
// target is a hint for a diagram without a process; an entry with a process takes the process target.
function importedDmnOf(value: unknown): { xml: string; target: 'none' | 'c7' | 'c8' | undefined } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { version, xml, target } = value as Record<string, unknown>;
  if (version !== 1 || !looksLikeDmnXml(xml) || xml.length > MAX_DMN_XML_CHARS) return null;
  return { xml, target: isExecutionTarget(target) ? target : undefined };
}
const MAX_IMPORT_XML = 2_000_000; // chars; a larger draft is dropped, the graph still imports

/**
 * Adds each usable backup entry as a new diagram; never overwrites. An entry with a null graph
 * is kept only when it has chat, decisions or a requirements document. Entries with an invalid graph or no usable data are skipped.
 * Throws if storage runs out mid-import; diagrams already added stay.
 */
export function importWorkspace(json: string): { imported: number; skipped: number } {
  let data: { app?: unknown; version?: unknown; diagrams?: unknown };
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error(t('workspace.notBackup'));
  }
  if (!data || data.app !== BACKUP_APP || typeof data.version !== 'number' || !Array.isArray(data.diagrams)) {
    throw new Error(t('workspace.notBackup'));
  }
  if (data.version > BACKUP_VERSION_V2) throw new Error(t('workspace.backupNewer'));
  if (data.version !== BACKUP_VERSION_V1 && data.version !== BACKUP_VERSION_V2) throw new Error(t('workspace.notBackup'));
  const storage = getStoragePort();
  let imported = 0;
  let skipped = 0;
  for (const item of data.diagrams as unknown[]) {
    const { name, richGraph, chat, canvasXml, forms, dmn, reqdoc } = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const parsed = richGraph == null ? null : RichGraph.safeParse(richGraph);
    // A backup of v0.4.0 holds graphs in the older shape; they are stored in the first-class one.
    const graph = parsed?.success ? { success: true as const, data: migrateOwnedFields(parsed.data) } : parsed;
    const messages = (Array.isArray(chat) ? chat.filter(isChatMessage) : []).slice(-MAX_IMPORT_CHAT);
    const importedDmn = importedDmnOf(dmn);
    const importedReqdoc = importedReqdocOf(reqdoc);
    if ((graph && !graph.success) || (!graph && messages.length === 0 && !importedDmn && !importedReqdoc)) {
      skipped++;
      continue;
    }
    const baseName = (typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LENGTH) : '') || defaultName();
    const entry = newEntry(`${baseName} (imported)`);
    const keys = [
      scopedKey(GRAPH_KEY_V2, entry.id),
      scopedKey(CHAT_KEY, entry.id),
      scopedKey(DRAFT_KEY, entry.id),
      scopedKey(ARRANGED_KEY, entry.id),
      scopedKey(FORMS_KEY_V1, entry.id),
      scopedKey(DMN_KEY_V1, entry.id),
      scopedKey(REQDOC_KEY_V1, entry.id),
    ];
    let ok = !!storage;
    try {
      if (graph?.success) {
        if (storage) writeGraph(storage, (base) => scopedKey(base, entry.id), graph.data, new Date().toISOString());
      }
      storage?.set(keys[1], JSON.stringify(messages));
      if (graph?.success && typeof canvasXml === 'string' && canvasXml && canvasXml.length <= MAX_IMPORT_XML) {
        const now = new Date().toISOString();
        const draft = { version: 1, baseUpdatedAt: graph.data.meta.updatedAt, savedAt: now, xml: canvasXml };
        storage?.set(keys[2], JSON.stringify(draft));
      }
      // The flag only means something next to the draft that holds the positions: boot draws a
      // fresh layout without one. So a kept draft sets it, and a bare `arranged` in a backup does not.
      if (storage?.get(keys[2])) storage.set(keys[3], '1');
      const importedForms = importedFormsOf(forms);
      if (Object.keys(importedForms.forms).length > 0)
        storage?.set(keys[4], serializeFormsRecord(importedForms, new Date().toISOString()));
      if (importedDmn) {
        const target = graph?.success ? graphTarget(graph.data) : (importedDmn.target ?? 'none');
        storage?.set(keys[5], serializeDmnRecord(importedDmn.xml, target, new Date().toISOString()));
      }
      if (importedReqdoc) storage?.set(keys[6], serializeReqdocRecord(importedReqdoc, new Date().toISOString()));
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
          storage?.remove(key);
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

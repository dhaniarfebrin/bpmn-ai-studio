import { hasNewerKey, REQDOC_KEY_V1 } from '../storageSchema';
import type { StoragePort } from '../storagePort';
import { emptyRegistry, parseRegistry, type IdRegistry } from './ids';
import { ALL_NOTE_FIELDS, type NoteField } from './derive/noteFields';
import { SECTION_IDS, type DocItem, type DocLang, type DocTemplate, type SectionId } from './model';

/**
 * Pure read/serialize of the requirements-document sidecar of one diagram (`bpmn-studio.reqdoc.v1[@diagramId]`).
 * No workspace import, so workspace.ts can use it for backups without an import cycle (same split as
 * dmnRecord.ts and formRecord.ts).
 *
 * Record: `{ version: 1, savedAt, registry, sections, meta }`. The document itself is derived on every open;
 * only what the code cannot rebuild is stored: the id registry (so a printed `FR-03` keeps its meaning), the
 * user's per-section edits and toggles, the accepted AI items, and the cover fields.
 */
export const REQDOC_RECORD_VERSION = 1;

// No IndexedDB yet, so the localStorage budget is guarded by size caps instead.
/** Chars of one stored or imported record (as JSON); a larger one is refused. */
export const MAX_REQDOC_CHARS = 1_000_000;
/** Chars of one edited or AI-written text. */
export const MAX_REQDOC_TEXT_CHARS = 20_000;
export const MAX_REQDOC_AI_ITEMS = 100;
export const MAX_REQDOC_REFS = 50;
/** Elements that may carry analyst notes. */
export const MAX_REQDOC_NOTE_ELEMENTS = 500;
const MAX_META_CHARS = 200;
const HASH_CHARS = 64;

export type StoredAiItem = Pick<DocItem, 'text' | 'refs' | 'status'> & { reqId?: string };

export interface StoredSection {
  /** AI-written items the user applied, and the section hash they were written for. */
  ai?: { items: StoredAiItem[]; baseHash: string };
  /** The user's replacement text, and the section hash it was edited from. */
  override?: { text: string; baseHash: string };
  /** Only stored when the user turned the section off or on against its default. */
  enabled?: boolean;
}

export interface StoredMeta {
  template?: DocTemplate;
  lang?: DocLang;
  title?: string;
  version?: string;
  date?: string;
  author?: string;
  client?: string;
  status?: string;
}

/** Analyst notes per diagram element id and field (`input`, `sla`, ...); a field holds free text. */
export type StepNotes = Record<string, Partial<Record<NoteField, string>>>;
/** Target value per non-functional checklist item, keyed by its source key (`nfr:performance`). */
export type NfrValues = Record<string, string>;

/** Who is Accountable, Consulted and Informed per task element id; free text, Responsible is the lane. */
export type RaciRole = 'a' | 'c' | 'i';
export type RaciFills = Record<string, Partial<Record<RaciRole, string>>>;
export const RACI_ROLES: readonly RaciRole[] = ['a', 'c', 'i'];

export interface ReqdocState {
  registry: IdRegistry;
  sections: Partial<Record<SectionId, StoredSection>>;
  meta: StoredMeta;
  /** Absent while empty, so a record that never had notes reads and writes as before. */
  notes?: StepNotes;
  nfrValues?: NfrValues;
  raci?: RaciFills;
}

export type ReqdocRead = {
  state: ReqdocState;
  /** The record is from a newer build: show nothing, write nothing. */
  newer: boolean;
};

export const emptyReqdoc = (): ReqdocState => ({ registry: emptyRegistry(), sections: {}, meta: {} });

export const isReqdocEmpty = (s: ReqdocState): boolean =>
  Object.keys(s.registry.issued).length === 0 &&
  Object.keys(s.registry.next).length === 0 &&
  Object.keys(s.sections).length === 0 &&
  Object.keys(s.meta).length === 0 &&
  Object.keys(s.notes ?? {}).length === 0 &&
  Object.keys(s.nfrValues ?? {}).length === 0 &&
  Object.keys(s.raci ?? {}).length === 0;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_REQDOC_TEXT_CHARS;
const hash = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= HASH_CHARS;

function aiItemOf(raw: unknown): StoredAiItem | null {
  if (!isObj(raw) || !text(raw.text) || !raw.text.trim()) return null;
  if (raw.status !== 'ok' && raw.status !== 'confirm') return null;
  const refs = Array.isArray(raw.refs)
    ? raw.refs.filter((r): r is string => typeof r === 'string' && r.length <= MAX_META_CHARS).slice(0, MAX_REQDOC_REFS)
    : [];
  const item: StoredAiItem = { text: raw.text, refs, status: raw.status };
  if (typeof raw.reqId === 'string' && raw.reqId.length <= 20) item.reqId = raw.reqId;
  return item;
}

function sectionOf(raw: unknown): StoredSection | null {
  if (!isObj(raw)) return null;
  const out: StoredSection = {};
  if (isObj(raw.ai) && hash(raw.ai.baseHash) && Array.isArray(raw.ai.items)) {
    const items = raw.ai.items.slice(0, MAX_REQDOC_AI_ITEMS).map(aiItemOf).filter((i): i is StoredAiItem => !!i);
    if (items.length > 0) out.ai = { items, baseHash: raw.ai.baseHash };
  }
  if (isObj(raw.override) && text(raw.override.text) && hash(raw.override.baseHash))
    out.override = { text: raw.override.text, baseHash: raw.override.baseHash };
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
  return Object.keys(out).length > 0 ? out : null;
}

const META_TEXT = ['title', 'version', 'date', 'author', 'client', 'status'] as const;

function metaOf(raw: unknown): StoredMeta {
  const out: StoredMeta = {};
  if (!isObj(raw)) return out;
  if (raw.template === 'prd' || raw.template === 'srs') out.template = raw.template;
  if (raw.lang === 'en' || raw.lang === 'id') out.lang = raw.lang;
  for (const key of META_TEXT) {
    const v = raw[key];
    if (typeof v === 'string' && v.length <= MAX_META_CHARS) out[key] = v;
  }
  return out;
}

function notesOf(raw: unknown): StepNotes {
  const out: StepNotes = {};
  if (!isObj(raw)) return out;
  for (const [elementId, fields] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_REQDOC_NOTE_ELEMENTS) break;
    if (!isObj(fields) || elementId.length > MAX_META_CHARS) continue;
    const kept: Partial<Record<NoteField, string>> = {};
    for (const field of ALL_NOTE_FIELDS) {
      const v = fields[field];
      if (text(v) && v.trim()) kept[field] = v;
    }
    if (Object.keys(kept).length > 0) out[elementId] = kept;
  }
  return out;
}

function nfrValuesOf(raw: unknown): NfrValues {
  const out: NfrValues = {};
  if (!isObj(raw)) return out;
  for (const [key, v] of Object.entries(raw))
    if (key.startsWith('nfr:') && key.length <= MAX_META_CHARS && text(v) && v.trim()) out[key] = v;
  return out;
}

function raciOf(raw: unknown): RaciFills {
  const out: RaciFills = {};
  if (!isObj(raw)) return out;
  for (const [elementId, roles] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_REQDOC_NOTE_ELEMENTS) break;
    if (!isObj(roles) || elementId.length > MAX_META_CHARS) continue;
    const kept: Partial<Record<RaciRole, string>> = {};
    for (const role of RACI_ROLES) {
      const v = roles[role];
      if (text(v) && v.trim()) kept[role] = v;
    }
    if (Object.keys(kept).length > 0) out[elementId] = kept;
  }
  return out;
}

/**
 * The members of a stored record or of a backup member, checked field by field. Unknown section ids,
 * malformed entries and over-long texts are dropped; the registry is read defensively. Never throws.
 */
export function reqdocFromParts(raw: unknown): ReqdocState {
  if (!isObj(raw)) return emptyReqdoc();
  const sections: ReqdocState['sections'] = {};
  if (isObj(raw.sections))
    for (const id of SECTION_IDS) {
      const section = sectionOf(raw.sections[id]);
      if (section) sections[id] = section;
    }
  const notes = notesOf(raw.notes);
  const nfrValues = nfrValuesOf(raw.nfrValues);
  const raci = raciOf(raw.raci);
  return {
    registry: parseRegistry(raw.registry),
    sections,
    meta: metaOf(raw.meta),
    ...(Object.keys(notes).length > 0 ? { notes } : {}),
    ...(Object.keys(nfrValues).length > 0 ? { nfrValues } : {}),
    ...(Object.keys(raci).length > 0 ? { raci } : {}),
  };
}

export function readReqdocRecord(port: StoragePort, scopedKey: string): ReqdocRead {
  const none: ReqdocRead = { state: emptyReqdoc(), newer: false };
  if (hasNewerKey(port, REQDOC_KEY_V1, scopedKey)) return { ...none, newer: true };
  const raw = port.get(scopedKey);
  if (!raw) return none;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === 'number' && parsed.version > REQDOC_RECORD_VERSION) return { ...none, newer: true };
    if (parsed.version !== REQDOC_RECORD_VERSION) return none;
    return { state: reqdocFromParts(parsed), newer: false };
  } catch {
    return none;
  }
}

export function serializeReqdocRecord(state: ReqdocState, savedAt: string): string {
  return JSON.stringify({
    version: REQDOC_RECORD_VERSION,
    savedAt,
    registry: state.registry,
    sections: state.sections,
    meta: state.meta,
    ...(state.notes && Object.keys(state.notes).length > 0 ? { notes: state.notes } : {}),
    ...(state.nfrValues && Object.keys(state.nfrValues).length > 0
      ? { nfrValues: state.nfrValues }
      : {}),
    ...(state.raci && Object.keys(state.raci).length > 0 ? { raci: state.raci } : {}),
  });
}

/**
 * The `reqdoc` member of a backup entry: usable only at version 1, within the size cap, and when it holds
 * something. Anything else is dropped (the diagram still imports).
 */
export function importedReqdocOf(value: unknown): ReqdocState | null {
  if (!isObj(value) || value.version !== REQDOC_RECORD_VERSION) return null;
  if (JSON.stringify(value).length > MAX_REQDOC_CHARS) return null;
  const state = reqdocFromParts(value);
  return isReqdocEmpty(state) ? null : state;
}

import type { BuildOptions } from './build';
import type { IdRegistry } from './ids';
import {
  REQ_KINDS,
  type DocItem,
  type DocModel,
  type DocSection,
  type DocTable,
  type SectionId,
} from './model';
import type { NoteField } from './derive/noteFields';
import {
  MAX_REQDOC_NOTE_ELEMENTS,
  MAX_REQDOC_TEXT_CHARS,
  type RaciRole,
  type ReqdocState,
  type StoredAiItem,
  type StoredMeta,
  type StoredSection,
} from './reqdocRecord';

/**
 * What the user changed, laid over what the code derived: the stored switches and edits become the
 * enabled flags and overrides of the document, and the readiness counts read the result. Pure; the
 * workspace, the exports and the tests all go through here, so the preview and the files agree.
 */

const TEXT_FIELDS = ['title', 'version', 'date', 'author', 'client', 'status'] as const;

/** Cover fields the user filled in, as build options; a blank field keeps the generated value. */
export function metaOptions(meta: StoredMeta): BuildOptions['meta'] {
  const out: NonNullable<BuildOptions['meta']> = {};
  for (const key of TEXT_FIELDS) {
    const value = meta[key];
    if (value?.trim()) out[key] = value.trim();
  }
  return out;
}

const aiItemOf = (item: StoredAiItem): DocItem => ({
  ...(item.reqId ? { reqId: item.reqId } : {}),
  text: item.text,
  refs: item.refs,
  status: item.status,
  origin: 'ai',
});

/**
 * The built document with the stored switches, overrides and applied AI items laid over it. An `ai` section
 * prints the AI items in place of its placeholder; a `mixed` section prints them after its derived lines; a
 * derived section never takes them. `digest` is the digest of the input the document is built from: AI items
 * written for another one are marked outdated.
 */
export function composeDoc(built: DocModel, state: ReqdocState, digest?: string): DocModel {
  return {
    ...built,
    sections: built.sections.map((section) => {
      const stored = state.sections[section.id];
      const ai = section.kind === 'derived' ? undefined : stored?.ai;
      const written = ai ? ai.items.map(aiItemOf) : [];
      return {
        ...section,
        enabled: stored?.enabled ?? section.enabled,
        ...(ai
          ? {
              items: section.kind === 'ai' ? written : [...section.items, ...written],
              ai: { outdated: digest !== undefined && ai.baseHash !== digest },
            }
          : {}),
        ...(stored?.override ? { override: stored.override } : {}),
      };
    }),
  };
}

/** AI items the user applied, written for an older state of the diagram than the one now derived. */
export const isAiOutdated = (section: DocSection): boolean =>
  !section.override && !!section.ai?.outdated;

/** An edit or applied AI text made against an older version of the section than the one now derived. */
export const isOutdated = (section: DocSection): boolean =>
  (!!section.override && section.override.baseHash !== section.hash) || isAiOutdated(section);

export interface Readiness {
  /** Lines and table rows that are to confirm, in sections that print their derived content. */
  confirm: number;
  /** Open questions listed in the document. */
  questions: number;
  /** Switched-on sections whose edit is older than the diagram. */
  outdated: number;
}

const toConfirm = (items: readonly DocItem[], tables: readonly DocTable[] = []): number =>
  items.filter((i) => i.status === 'confirm').length +
  tables.reduce((n, table) => n + table.rows.filter((r) => r.status === 'confirm').length, 0);

export function readiness(doc: DocModel): Readiness {
  const out: Readiness = { confirm: 0, questions: 0, outdated: 0 };
  for (const section of doc.sections) {
    if (!section.enabled) continue;
    if (isOutdated(section)) out.outdated += 1;
    if (section.override) continue;
    out.confirm += toConfirm(section.items, section.tables);
    for (const step of section.steps ?? []) out.confirm += toConfirm(step.items, step.tables);
    if (section.id === 'questions') out.questions += section.items.filter((i) => i.reqId).length;
  }
  return out;
}

/** A state with `change` applied to one section's stored entry; an entry left empty is dropped. */
function withSection(
  state: ReqdocState,
  id: SectionId,
  change: (entry: StoredSection) => StoredSection
): ReqdocState {
  const entry = change({ ...state.sections[id] });
  const sections = { ...state.sections };
  if (Object.keys(entry).length === 0) delete sections[id];
  else sections[id] = entry;
  return { ...state, sections };
}

function omit(entry: StoredSection, key: keyof StoredSection): StoredSection {
  const copy = { ...entry };
  delete copy[key];
  return copy;
}

/** Switches a section on or off; the stored flag exists only while it differs from the template default. */
export function withEnabled(
  state: ReqdocState,
  id: SectionId,
  enabled: boolean,
  templateDefault: boolean
): ReqdocState {
  return withSection(state, id, (entry) =>
    enabled === templateDefault ? omit(entry, 'enabled') : { ...entry, enabled }
  );
}

/** Stores the user's text for a section, written against the hash of the section as derived now. */
export function withOverride(
  state: ReqdocState,
  id: SectionId,
  text: string,
  baseHash: string
): ReqdocState {
  return withSection(state, id, (entry) =>
    text.trim() ? { ...entry, override: { text, baseHash } } : omit(entry, 'override')
  );
}

/** Drops the edit: the section prints what the diagram derives again. */
export function withoutOverride(state: ReqdocState, id: SectionId): ReqdocState {
  return withSection(state, id, (entry) => omit(entry, 'override'));
}

/** Keeps the edit against the diagram as it is now: the Outdated mark goes. */
export function withKeptOverride(state: ReqdocState, section: DocSection): ReqdocState {
  const current = state.sections[section.id]?.override;
  return current ? withOverride(state, section.id, current.text, section.hash) : state;
}

const storedAiItem = (item: DocItem): StoredAiItem => ({
  ...(item.reqId ? { reqId: item.reqId } : {}),
  text: item.text,
  refs: item.refs,
  status: item.status,
});

/** Stores the AI items the user applied, written for the input whose digest is `baseHash`. They replace the user's own text. */
export function withAi(
  state: ReqdocState,
  id: SectionId,
  items: readonly DocItem[],
  baseHash: string
): ReqdocState {
  return withSection(state, id, (entry) => {
    const rest = omit(omit(entry, 'override'), 'ai');
    return items.length > 0 ? { ...rest, ai: { items: items.map(storedAiItem), baseHash } } : rest;
  });
}

/** Drops the applied AI items: the section prints what the diagram derives again. */
export function withoutAi(state: ReqdocState, id: SectionId): ReqdocState {
  return withSection(state, id, (entry) => omit(entry, 'ai'));
}

/** Keeps the applied AI items against the diagram as it is now: the Outdated mark goes. */
export function withKeptAi(state: ReqdocState, id: SectionId, digest: string): ReqdocState {
  const current = state.sections[id]?.ai;
  return current
    ? withSection(state, id, (entry) => ({ ...entry, ai: { ...current, baseHash: digest } }))
    : state;
}

/** Stores one analyst note; a blank text removes it, and an element left without notes is dropped. A refused change returns the same state. */
export function withNote(
  state: ReqdocState,
  elementId: string,
  field: NoteField,
  value: string
): ReqdocState {
  const text = value.trim();
  if (text.length > MAX_REQDOC_TEXT_CHARS) return state;
  const notes = { ...state.notes };
  const entry = { ...notes[elementId] };
  if (text) {
    if (!notes[elementId] && Object.keys(notes).length >= MAX_REQDOC_NOTE_ELEMENTS) return state;
    entry[field] = text;
  } else delete entry[field];
  if (Object.keys(entry).length > 0) notes[elementId] = entry;
  else delete notes[elementId];
  const rest = { ...state };
  delete rest.notes;
  return Object.keys(notes).length > 0 ? { ...rest, notes } : rest;
}

/** Drops the notes of these elements (the elements are gone from the diagram). */
export function withoutNotes(state: ReqdocState, elementIds: readonly string[]): ReqdocState {
  if (!state.notes || !elementIds.some((id) => id in state.notes!)) return state;
  const notes = { ...state.notes };
  for (const id of elementIds) delete notes[id];
  const rest = { ...state };
  delete rest.notes;
  return Object.keys(notes).length > 0 ? { ...rest, notes } : rest;
}

/** Stores the target value of one checklist item (`nfr:performance`); blank removes it. */
export function withNfrValue(state: ReqdocState, key: string, value: string): ReqdocState {
  const text = value.trim();
  if (text.length > MAX_REQDOC_TEXT_CHARS) return state;
  const values = { ...state.nfrValues };
  if (text) values[key] = text;
  else delete values[key];
  const rest = { ...state };
  delete rest.nfrValues;
  return Object.keys(values).length > 0 ? { ...rest, nfrValues: values } : rest;
}

/** Stores who is Accountable, Consulted or Informed for one task; blank removes it. A refused change returns the same state. */
export function withRaci(
  state: ReqdocState,
  elementId: string,
  role: RaciRole,
  value: string
): ReqdocState {
  const text = value.trim();
  if (text.length > MAX_REQDOC_TEXT_CHARS) return state;
  const raci = { ...state.raci };
  const entry = { ...raci[elementId] };
  if (text) {
    if (!raci[elementId] && Object.keys(raci).length >= MAX_REQDOC_NOTE_ELEMENTS) return state;
    entry[role] = text;
  } else delete entry[role];
  if (Object.keys(entry).length > 0) raci[elementId] = entry;
  else delete raci[elementId];
  const rest = { ...state };
  delete rest.raci;
  return Object.keys(raci).length > 0 ? { ...rest, raci } : rest;
}

/** Drops the RACI fills of these elements (the elements are gone from the diagram). */
export function withoutRaci(state: ReqdocState, elementIds: readonly string[]): ReqdocState {
  if (!state.raci || !elementIds.some((id) => id in state.raci!)) return state;
  const raci = { ...state.raci };
  for (const id of elementIds) delete raci[id];
  const rest = { ...state };
  delete rest.raci;
  return Object.keys(raci).length > 0 ? { ...rest, raci } : rest;
}

export function withMeta(state: ReqdocState, patch: StoredMeta): ReqdocState {
  return { ...state, meta: { ...state.meta, ...patch } };
}

/** The plain text an edit starts from: each line and each table row as a bullet. */
export function sectionText(section: DocSection): string {
  const bullets = (items: readonly DocItem[], tables: readonly DocTable[] = []) => [
    ...items.map((item) =>
      `- ${[item.reqId, item.text].filter(Boolean).join(' ')}`.replace(/\n/g, ' ')
    ),
    ...tables.flatMap((table) =>
      table.rows.map((row) => `- ${row.cells.filter(Boolean).join(' | ')}`)
    ),
  ];
  const cards = (section.steps ?? []).flatMap((step) => [
    `${step.number}. ${step.title}`,
    ...bullets(step.items, step.tables),
  ]);
  return [...bullets(section.items, section.tables), ...cards].join('\n');
}

/** The same numbers issued and the same highest number per kind, whatever the key order. */
export function sameRegistry(a: IdRegistry, b: IdRegistry): boolean {
  const issued = Object.entries(a.issued);
  return (
    issued.length === Object.keys(b.issued).length &&
    issued.every(([key, n]) => b.issued[key] === n) &&
    REQ_KINDS.every((kind) => (a.next[kind] ?? 0) === (b.next[kind] ?? 0))
  );
}

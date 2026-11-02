import type { BuildOptions } from './build';
import type { IdRegistry } from './ids';
import { REQ_KINDS, type DocModel, type DocSection, type SectionId } from './model';
import type { ReqdocState, StoredMeta, StoredSection } from './reqdocRecord';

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

/** The built document with the stored switches and overrides applied. */
export function composeDoc(built: DocModel, state: ReqdocState): DocModel {
  return {
    ...built,
    sections: built.sections.map((section) => {
      const stored = state.sections[section.id];
      return {
        ...section,
        enabled: stored?.enabled ?? section.enabled,
        ...(stored?.override ? { override: stored.override } : {}),
      };
    }),
  };
}

/** An edit made against an older version of the section than the one now derived. */
export const isOutdated = (section: DocSection): boolean =>
  !!section.override && section.override.baseHash !== section.hash;

export interface Readiness {
  /** Lines and table rows that are to confirm, in sections that print their derived content. */
  confirm: number;
  /** Open questions listed in the document. */
  questions: number;
  /** Switched-on sections whose edit is older than the diagram. */
  outdated: number;
}

export function readiness(doc: DocModel): Readiness {
  const out: Readiness = { confirm: 0, questions: 0, outdated: 0 };
  for (const section of doc.sections) {
    if (!section.enabled) continue;
    if (isOutdated(section)) out.outdated += 1;
    if (section.override) continue;
    out.confirm +=
      section.items.filter((i) => i.status === 'confirm').length +
      (section.tables ?? []).reduce(
        (n, table) => n + table.rows.filter((r) => r.status === 'confirm').length,
        0
      );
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

export function withMeta(state: ReqdocState, patch: StoredMeta): ReqdocState {
  return { ...state, meta: { ...state.meta, ...patch } };
}

/** The plain text an edit starts from: each line and each table row as a bullet. */
export function sectionText(section: DocSection): string {
  const lines = section.items.map((item) =>
    `- ${[item.reqId, item.text].filter(Boolean).join(' ')}`.replace(/\n/g, ' ')
  );
  const rows = (section.tables ?? []).flatMap((table) =>
    table.rows.map((row) => `- ${row.cells.filter(Boolean).join(' | ')}`)
  );
  return [...lines, ...rows].join('\n');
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

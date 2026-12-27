/**
 * The requirements document as data: the one structure the derivers fill and the renderers
 * (preview, Markdown, DOCX) read. Pure types, no React, no LLM.
 */

export type DocTemplate = 'prd' | 'srs';
export type DocLang = 'en' | 'id';

/**
 * Requirement id kinds. The prefix is the printed id (`FR-03`): US user story, FR functional
 * requirement, BR business rule, DATA data item, UI screen, INT interface, EVT event or timing,
 * EXC exception, AC acceptance criterion, NFR non-functional requirement, RACI responsibility row, Q open question.
 */
export const REQ_KINDS = [
  'US',
  'FR',
  'BR',
  'DATA',
  'UI',
  'INT',
  'EVT',
  'EXC',
  'AC',
  'NFR',
  'RACI',
  'Q',
] as const;
export type ReqKind = (typeof REQ_KINDS)[number];

/**
 * Section ids. A section that exists in both templates keeps one id, so a PRD item and an SRS
 * item for the same source share the requirement id.
 */
export const SECTION_IDS = [
  'info',
  'summary',
  'goals',
  'users',
  'scope',
  'stories',
  'flow',
  'rules',
  'integrations',
  'acceptance',
  'metrics',
  'questions',
  'assumptions',
  'introduction',
  'overall',
  'interfaces',
  'functional',
  'journey',
  'data',
  'events',
  'nfr',
  'traceability',
  'engine',
  'diagram',
  'raci',
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** `derived` is built by code, `ai` only by the optional model call, `mixed` has both parts. */
export type SectionKind = 'derived' | 'ai' | 'mixed';

export type ItemStatus = 'ok' | 'confirm';
export type ItemOrigin = 'derived' | 'ai' | 'user';

export interface DocItem {
  /** Printed requirement id (`FR-03`), only on items that are requirements. */
  reqId?: string;
  text: string;
  /** Diagram element ids, field keys or decision ids this item comes from (opaque refs). */
  refs: string[];
  /** `confirm` marks a fact nobody has decided yet; nobody may fill it by guessing. */
  status: ItemStatus;
  origin: ItemOrigin;
}

export interface SectionOverride {
  text: string;
  /** The section hash the user edited from; a different current hash means the edit is outdated. */
  baseHash: string;
}

export interface DocTableRow {
  cells: string[];
  /** `confirm` when the fact in this row is to confirm. */
  status: ItemStatus;
  /** Diagram element ids this row comes from (opaque refs). */
  refs?: string[];
}

/** A table inside a section: a screen's fields, a decision table or the traceability matrix. */
export interface DocTable {
  /** The table prints after the first `after` items of the section (0: before the first item). */
  after: number;
  head: string[];
  rows: DocTableRow[];
  /** Columns that hold ids and print as code. */
  code?: number[];
}

/**
 * One card of the SRS journey: a step of the process in reading order, with the requirements,
 * screen and rules that belong to it. Everything on it is regrouped from items the derivers made,
 * so its requirement ids are the ones the other sections use.
 */
export interface DocStep {
  /** Diagram element id; empty on the closing "general" card of items that point at no step. */
  elementId: string;
  /** Position in the journey, from 1 (cards that were left out are not counted). */
  number: number;
  title: string;
  /** Printed element type (`user task`); empty on the general card. */
  type: string;
  lane?: string;
  /** Subprocess nesting (0 at the top level). */
  depth: number;
  /** How the process gets here when it is not simply the previous card (branch, exception, not reached). */
  via?: string;
  /** Requirement ids printed on the card, with the data items it collects or shows. */
  reqIds: string[];
  items: DocItem[];
  /** Tables of the card (screen fields, a decision table); `after` counts the card's own items. */
  tables: DocTable[];
  /** Where the process goes next, one line per way out. */
  next?: string[];
  /** Ids of the acceptance criteria whose paths split at this step. */
  scenarios: string[];
  /** Ids of the open questions about this step. */
  questions: string[];
}

export interface DocSection {
  id: SectionId;
  /** Key of the heading in the text tables (`templates/text.en.ts`). */
  titleKey: string;
  kind: SectionKind;
  enabled: boolean;
  items: DocItem[];
  /** Tables of the section. A line that a table row says again is not in `items`. */
  tables?: DocTable[];
  /** The `journey` section: one card per step, in reading order. */
  steps?: DocStep[];
  /** FNV-1a of the input slice this section was derived from. */
  hash: string;
  override?: SectionOverride;
  /** Set when the section prints AI items the user applied; `outdated` when the diagram changed since they were written. */
  ai?: { outdated: boolean };
}

export interface DocMeta {
  title: string;
  version: string;
  date: string;
  author: string;
  client: string;
  status: string;
  /** `graph.meta.updatedAt` of the diagram the document was generated from. */
  sourceUpdatedAt?: string;
}

export interface DocModel {
  template: DocTemplate;
  lang: DocLang;
  meta: DocMeta;
  sections: DocSection[];
}

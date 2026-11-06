import { fnv1a } from '../hash';
import type { LinkIssue } from '../dmn/decisionLink';
import type { DmnProjection } from '../dmn/dmnProject';
import type { DmnIssue } from '../dmn/dmnValidate';
import type { EngineIssue } from '../engineLint/engineLint';
import type { FormIssue } from '../forms/formValidate';
import type { FormSpec } from '../forms/formSpec';
import type { RichGraph } from '../richGraphSchema';
import type { DocItem, DocStep, DocTable, SectionKind } from './model';

/**
 * The input bundle of the requirements document and the hashes of its slices. The caller runs the
 * checks (forms, links, DMN, engine lint) and hands the results in, so `build` stays pure and
 * synchronous; DMN XML is parsed at the edge and arrives as the projection.
 */

/** Results of the checks the open questions are built from. Absent: that check was not run. */
export interface ReqDocIssues {
  form?: readonly FormIssue[];
  link?: readonly LinkIssue[];
  dmn?: readonly DmnIssue[];
  engine?: readonly EngineIssue[];
  /** A decision file exists but could not be read. */
  dmnUnreadable?: boolean;
}

export interface ReqDocInput {
  graph: RichGraph;
  /** Stored forms of the open diagram, by User Task id. */
  forms: Readonly<Record<string, FormSpec>>;
  /** The decision file as the DMN projection; `null` when the diagram has none. */
  dmn: DmnProjection | null;
  issues: ReqDocIssues;
}

/** Keys that never reach a hash: engine data, timestamps and edit history, canvas positions. */
const NOT_CONTENT = new Set(['ext', 'meta', 'layout']);

/** FNV-1a of a JSON slice. Callers pass only what the section is built from. */
export function hashSlice(slice: unknown): string {
  return fnv1a(JSON.stringify(slice));
}

/**
 * Hash of everything the document is derived from: the diagram without engine data, timestamps and
 * layout, the forms (by task id, in a fixed order) and the DMN projection. Moving a shape or saving
 * the diagram again does not change it; renaming a step or adding a field does.
 */
export function digestHash(input: Pick<ReqDocInput, 'graph' | 'forms' | 'dmn'>): string {
  const forms = Object.keys(input.forms)
    .sort()
    .map((id) => [id, input.forms[id]]);
  return fnv1a(
    JSON.stringify([input.graph, forms, input.dmn], (key, value) =>
      NOT_CONTENT.has(key) ? undefined : value
    )
  );
}

/**
 * Hash of a section: what its items and tables are made from. A derived section is made from its own items
 * (they are the projection of the slice). A section the model may also write (`ai`, `mixed`) reads
 * the whole digest, so its text goes stale when anything in the diagram, forms or decisions changes.
 */
export function sectionHash(
  kind: SectionKind,
  items: readonly DocItem[],
  digest: string,
  tables: readonly DocTable[] = [],
  steps: readonly DocStep[] = []
): string {
  const slice =
    steps.length > 0 ? [items, tables, steps] : tables.length > 0 ? [items, tables] : items;
  return hashSlice(kind === 'derived' ? slice : [digest, slice]);
}

import { recordDiagnostic } from '../diagnostics';
import { isNCName } from '../extFormat';
import { flat } from '../promptText';
import { MAX_SELECTION } from '../selectionContext';
import { type IdTargetKind, locateId } from './dmnIds';
import type { DmnElement } from './dmnModdle';

/**
 * What the user selected in the Decisions workspace, as the model is told about it: the same
 * `[SELECTION]` pointer block the diagram uses (`selectionContext.ts`), for a decision, an input data
 * node, a rule row, or an input or output column. A selection chip in the composer can be built from
 * `DmnSelectionRef` and `describeDmnRef`.
 */

export type DmnSelectionRef = { kind: IdTargetKind; id: string; decisionId?: string };

export type ResolvedDmnSelection = { refs: DmnSelectionRef[]; overflow: number };

const list = (element: DmnElement, key: string) => (element[key] as DmnElement[] | undefined) ?? [];
const text = (element: DmnElement | undefined) => ((element?.text as string | undefined) ?? '').trim();

/**
 * Maps ids picked in the workspace (a drawn decision, a table row, a column header) to the items the
 * tree knows. An id it does not know (removed, never saved) is dropped. A duplicate counts once.
 */
export function resolveDmnSelection(ids: readonly string[], definitions: DmnElement, quiet = false): ResolvedDmnSelection {
  const refs: DmnSelectionRef[] = [];
  const seen = new Set<string>();
  const dropped: string[] = [];
  let overflow = 0;
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const found = locateId(definitions, id);
    if (!found) dropped.push(id);
    else if (refs.length >= MAX_SELECTION) overflow += 1;
    else refs.push(found);
  }
  if (!quiet && dropped.length > 0) recordDiagnostic('info', 'Selection dropped', dropped.slice(0, 8).join(', '));
  return { refs, overflow };
}

const decisionOf = (definitions: DmnElement, id: string | undefined) =>
  list(definitions, 'drgElement').find((element) => element.$type === 'dmn:Decision' && element.id === id);

/** What the user reads for one selected item. `row` is the 1-based position of a rule row. */
export interface DmnRefDescription {
  kind: IdTargetKind;
  /** The item's own name: decision or input data name, column label, else the input expression or output name. Empty when it has none. */
  name: string;
  /** The decision a rule or column belongs to. */
  decisionName?: string;
  row?: number;
}

export function describeDmnRef(definitions: DmnElement, ref: DmnSelectionRef): DmnRefDescription {
  if (ref.kind === 'decision' || ref.kind === 'inputData') {
    const element = list(definitions, 'drgElement').find((item) => item.id === ref.id);
    return { kind: ref.kind, name: (element?.name as string | undefined) ?? '' };
  }
  const decision = decisionOf(definitions, ref.decisionId);
  const table = decision?.decisionLogic as DmnElement | undefined;
  const decisionName = (decision?.name as string | undefined) ?? '';
  if (!table) return { kind: ref.kind, name: '', decisionName };
  if (ref.kind === 'rule') {
    return { kind: 'rule', name: '', decisionName, row: list(table, 'rule').findIndex((rule) => rule.id === ref.id) + 1 };
  }
  const column = list(table, ref.kind).find((item) => item.id === ref.id);
  const name =
    (column?.label as string | undefined) ||
    (ref.kind === 'input' ? text(column?.inputExpression as DmnElement | undefined) : (column?.name as string | undefined)) ||
    '';
  return { kind: ref.kind, name, decisionName };
}

const pointer = (id: string) => (isNCName(id) ? `${id} ` : '');

/**
 * One pointer line per item, plus a count of what did not fit. Empty when nothing is selected. Names are
 * one line of JSON text, so none of them can open a section; an id that is not an XML name is left out.
 */
export function dmnSelectionBlock(definitions: DmnElement, selection: ResolvedDmnSelection | undefined): string {
  if (!selection || (selection.refs.length === 0 && selection.overflow === 0)) return '';
  const quote = (value: string) => JSON.stringify(flat(value));
  const lines = selection.refs.map((ref) => {
    const info = describeDmnRef(definitions, ref);
    if (ref.kind === 'decision' || ref.kind === 'inputData') return `- ${ref.kind} ${pointer(ref.id)}${quote(info.name)}`;
    const owner = `of decision ${pointer(ref.decisionId ?? '')}${quote(info.decisionName ?? '')}`;
    const name = ref.kind === 'rule' ? `row ${info.row}` : info.name;
    return `- ${ref.kind} ${pointer(ref.id)}${quote(name)} ${owner}`;
  });
  if (selection.overflow > 0) lines.push(`- (${selection.overflow} more selected, not listed)`);
  return `\n\n[SELECTION]\n${lines.join('\n')}`;
}

/** The decisions a selection touches, in order: a decision, or the one a rule or column belongs to. */
export function selectedDecisionIds(selection: ResolvedDmnSelection | undefined): string[] {
  const ids: string[] = [];
  for (const ref of selection?.refs ?? []) {
    const id = ref.decisionId;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

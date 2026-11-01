import { t } from '../i18n';
import { resolveContainerIds } from './containerIds';
import { recordDiagnostic } from './diagnostics';
import { isNCName } from './extFormat';
import { kindLabel } from './friendlyMessages';
import { flat } from './promptText';
import type { RichGraph } from './richGraphSchema';

/** What the user selected on the canvas, as the model is told about it: a pointer into [STATE]. */
export type SelectionRef =
  | { kind: 'element' | 'flow' | 'lane' | 'pool'; id: string }
  | { kind: 'process' };

export type ResolvedSelection = { refs: SelectionRef[]; overflow: number };

export const MAX_SELECTION = 50;
// Chips shown before "+N", in the composer and under a sent message.
export const MAX_SELECTION_CHIPS = 3;
// Names shown in a history line; the rest is dropped.
const HISTORY_NAMES = 5;

/**
 * Maps canvas items to graph items. An id the graph does not know (a label, a shape drawn after the
 * last reconcile, a removed item) is dropped. A participant maps to its pool, or to the process when
 * the graph has no pool and the canvas shows an implicit one.
 */
export function resolveSelection(items: { id: string; type: string }[], graph: RichGraph, quiet = false): ResolvedSelection {
  const elements = new Set(graph.elements.map((element) => element.id));
  const flows = new Set(graph.flows.map((flow) => flow.id));
  const lanes = new Set((graph.lanes ?? []).map((lane) => lane.id));
  const pools = graph.pools ?? [];
  const poolIds = new Set(pools.map((pool) => pool.id));
  const participants = resolveContainerIds(graph).participants;

  const refs: SelectionRef[] = [];
  const seen = new Set<string>();
  const dropped: string[] = [];
  let overflow = 0;
  const add = (key: string, ref: SelectionRef) => {
    if (seen.has(key)) return;
    seen.add(key);
    if (refs.length >= MAX_SELECTION) overflow += 1;
    else refs.push(ref);
  };

  for (const { id, type } of items) {
    if (elements.has(id)) add(id, { kind: 'element', id });
    else if (flows.has(id)) add(id, { kind: 'flow', id });
    else if (lanes.has(id)) add(id, { kind: 'lane', id });
    else if (poolIds.has(id)) add(id, { kind: 'pool', id });
    else if (type === 'bpmn:Participant' && participants.includes(id)) {
      add(`pool:${id}`, { kind: 'pool', id: pools[participants.indexOf(id)].id });
    } else if (type === 'bpmn:Participant' && pools.length === 0) add('process', { kind: 'process' });
    else dropped.push(id);
  }
  if (!quiet && dropped.length > 0) recordDiagnostic('info', 'Selection dropped', dropped.slice(0, 8).join(', '));
  return { refs, overflow };
}

function nameOf(graph: RichGraph, ref: SelectionRef): string {
  if (ref.kind === 'process') return graph.process.name;
  if (ref.kind === 'flow') return graph.flows.find((flow) => flow.id === ref.id)?.label ?? '';
  if (ref.kind === 'element') {
    const element = graph.elements.find((item) => item.id === ref.id);
    return element?.name || element?.text || '';
  }
  const list = ref.kind === 'lane' ? (graph.lanes ?? []) : (graph.pools ?? []);
  return list.find((item) => item.id === ref.id)?.name ?? '';
}

/** One pointer line per item, plus a count of what did not fit. Empty when nothing is selected. */
export function selectionBlock(graph: RichGraph, selection: ResolvedSelection | undefined): string {
  if (!selection || (selection.refs.length === 0 && selection.overflow === 0)) return '';
  const lines = selection.refs.map((ref) => {
    const name = JSON.stringify(flat(nameOf(graph, ref)));
    if (ref.kind === 'process') return `- process ${name}`;
    // Imported ids are not checked on import; one that is not an XML name never reaches the model.
    return isNCName(ref.id) ? `- ${ref.kind} ${ref.id} ${name}` : `- ${ref.kind} ${name}`;
  });
  if (selection.overflow > 0) lines.push(`- (${selection.overflow} more selected, not listed)`);
  return `\n\n[SELECTION]\n${lines.join('\n')}`;
}

function describeFlow(graph: RichGraph, id: string): string {
  const flow = graph.flows.find((item) => item.id === id);
  if (!flow) return kindLabel('flow');
  const end = (ref: string) => nameOf(graph, { kind: 'element', id: ref }) || kindLabel(graph.elements.find((e) => e.id === ref)?.type ?? '');
  return t('chat.selection.flow', { from: end(flow.from), to: end(flow.to) });
}

/** What the user reads for one selected item: its name, else what it is. */
export function refLabel(graph: RichGraph, ref: SelectionRef): string {
  const name = nameOf(graph, ref).trim();
  if (name) return name;
  if (ref.kind === 'flow') return describeFlow(graph, ref.id);
  if (ref.kind === 'element') return kindLabel(graph.elements.find((e) => e.id === ref.id)?.type ?? '');
  return t(ref.kind === 'process' ? 'chat.selection.process' : ref.kind === 'lane' ? 'chat.selection.lane' : 'chat.selection.pool');
}

export function selectionLabels(graph: RichGraph, refs: SelectionRef[]): string[] {
  return refs.map((ref) => refLabel(graph, ref));
}

/** Names for a history line: " (selected: A, B)", or nothing. */
export function selectedSuffix(labels: string[] | undefined): string {
  const names = (labels ?? []).map(flat).filter(Boolean);
  if (names.length === 0) return '';
  const shown = names.slice(0, HISTORY_NAMES).join(', ');
  const rest = names.length - HISTORY_NAMES;
  return ` (selected: ${shown}${rest > 0 ? `, +${rest} more` : ''})`;
}

/**
 * Chips for the composer: one per canvas item, labelled as the user sees it. `id` is the canvas id,
 * so the chip's X can deselect it. Items the graph does not know yet keep the name they have on the canvas.
 */
export function selectionChips(
  items: { id: string; type: string; name: string }[],
  graph: RichGraph | null,
): { id: string; label: string }[] {
  return items.map((item) => {
    const named = item.name.trim();
    if (named) return { id: item.id, label: named };
    const ref = graph ? resolveSelection([item], graph, true).refs[0] : undefined;
    return { id: item.id, label: graph && ref ? refLabel(graph, ref) : kindLabel(item.type) };
  });
}

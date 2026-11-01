import { containerEngineChanged, type GraphOp } from '@/lib/graphDiff';
import type { RichGraph } from '@/lib/richGraphSchema';
import { kindLabel } from '@/lib/friendlyMessages';
import { graphTarget } from '@/lib/graphTarget';
import { PLACEHOLDER } from '@/lib/enginePlaceholders';
import { t } from '@/i18n';
import type { ChangeItem } from './types';

// Values the app writes itself for required fields (see fillPlaceholders): not code the AI wrote.
const PLACEHOLDER_VALUES = new Set<string>([
  ...Object.values(PLACEHOLDER.c7),
  ...Object.values(PLACEHOLDER.c8),
  'true',
  PLACEHOLDER.timer,
  ...Object.values(PLACEHOLDER.timerOf),
]);
const written = (value: string | undefined): string => (value && !PLACEHOLDER_VALUES.has(value.trim()) ? value : '');

// What an engine runs or evaluates after deployment: scripts, conditions, expressions, called process, timers.
function executionContent(element: RichGraph['elements'][number] | undefined): string {
  if (!element) return '';
  const { script, loop, calledElement, timer, attributes } = element;
  return [script, loop?.condition, loop?.cardinality, loop?.completionCondition, calledElement, timer?.value, attributes?.condition]
    .map(written)
    .filter(Boolean)
    .join('\n');
}

const REVIEW_NAMES = 3;
function reviewLine(names: string[]): ChangeItem | null {
  const unique = [...new Set(names)];
  if (unique.length === 0) return null;
  const rest = unique.length - REVIEW_NAMES;
  const what = unique.slice(0, REVIEW_NAMES).join(', ') + (rest > 0 ? ` +${rest}` : '');
  return { kind: 'other', text: t('ops.executionReview', { what }) };
}

/** The review line for a diagram the AI just drew (new or from an image), or null when it holds no code of its own. */
export function newDiagramReview(graph: RichGraph): string | null {
  if (graphTarget(graph) === 'none') return null;
  const nameOf = (id: string) => `"${graph.elements.find((element) => element.id === id)?.name || id}"`;
  const names = [
    ...graph.elements.filter((element) => executionContent(element)).map((element) => `${kindLabel(element.type)} "${element.name || element.id}"`),
    ...graph.flows
      .filter((flow) => written(flow.condition))
      .map((flow) => t('ops.connection', { from: nameOf(flow.from), to: nameOf(flow.to) })),
  ];
  return reviewLine(names)?.text ?? null;
}

export function summarizeOps(ops: GraphOp[]): string {
  const count = (kind: GraphOp['kind']) => ops.filter((op) => op.kind === kind).length;
  const parts: string[] = [];
  const created = count('create-element');
  const removed = count('remove-element');
  const updated = count('update-element');
  const flowChanges = count('create-flow') + count('remove-flow') + count('update-flow');
  if (created) parts.push(t('ops.added', { n: created }));
  if (removed) parts.push(t('ops.removed', { n: removed }));
  if (updated) parts.push(t('ops.updated', { n: updated }));
  if (flowChanges) parts.push(t('ops.flowChanges', { n: flowChanges }));
  return parts.join(', ') || t('ops.metadataOnly');
}

function collectChanges(
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
): ChangeItem[] {
  const prevById = new Map(prev.elements.map((element) => [element.id, element] as const));
  const nextById = new Map(next.elements.map((element) => [element.id, element] as const));
  const label = (element: { type: string; id: string; name: string } | undefined) =>
    element
      ? `${kindLabel(element.type)} "${element.name || element.id}"`
      : t('ops.element');
  const endpoint = (id: string) => {
    const element = nextById.get(id) ?? prevById.get(id);
    return `"${element?.name || id}"`;
  };
  const connection = (flow: { from: string; to: string }) =>
    t('ops.connection', { from: endpoint(flow.from), to: endpoint(flow.to) });
  const flowById = new Map([...prev.flows, ...next.flows].map((flow) => [flow.id, flow] as const));
  const flowLabel = (id: string) => {
    const flow = flowById.get(id);
    return flow ? connection(flow) : t('ops.connectionBare');
  };
  const details: ChangeItem[] = [];
  // On a diagram written for an engine, code or an expression the AI sets or changes needs a human look.
  const executes = graphTarget(next) !== 'none';
  const reviewed: string[] = [];
  const flagElement = (id: string) => {
    const after = executionContent(nextById.get(id));
    if (executes && after && after !== executionContent(prevById.get(id))) reviewed.push(label(nextById.get(id)));
  };
  const prevFlowById = new Map(prev.flows.map((flow) => [flow.id, flow] as const));
  const flagFlow = (id: string) => {
    const after = written(next.flows.find((flow) => flow.id === id)?.condition);
    if (executes && after && after !== prevFlowById.get(id)?.condition) reviewed.push(flowLabel(id));
  };

  // Pools and lanes are outside GraphOp. A structural review must name them,
  // otherwise a lane-only change looks like an unrelated element update.
  const prevPools = new Map((prev.pools ?? []).map((pool) => [pool.id, pool] as const));
  const nextPools = new Map((next.pools ?? []).map((pool) => [pool.id, pool] as const));
  for (const pool of nextPools.values()) {
    const previous = prevPools.get(pool.id);
    if (!previous) details.push({ kind: 'added', text: t('ops.addedPool', { name: pool.name || pool.id }) });
    else if (previous.name !== pool.name) details.push({ kind: 'renamed', text: t('ops.renamedPool', { from: previous.name || previous.id, to: pool.name || pool.id }) });
  }
  for (const pool of prevPools.values()) {
    if (!nextPools.has(pool.id)) details.push({ kind: 'removed', text: t('ops.removedPool', { name: pool.name || pool.id }) });
  }
  const prevLanes = new Map((prev.lanes ?? []).map((lane) => [lane.id, lane] as const));
  const nextLanes = new Map((next.lanes ?? []).map((lane) => [lane.id, lane] as const));
  for (const lane of nextLanes.values()) {
    const previous = prevLanes.get(lane.id);
    if (!previous) details.push({ kind: 'added', text: t('ops.addedLane', { name: lane.name || lane.id }) });
    else if (previous.name !== lane.name) details.push({ kind: 'renamed', text: t('ops.renamedLane', { from: previous.name || previous.id, to: lane.name || lane.id }) });
  }
  for (const lane of prevLanes.values()) {
    if (!nextLanes.has(lane.id)) details.push({ kind: 'removed', text: t('ops.removedLane', { name: lane.name || lane.id }) });
  }
  if (prev.process.name !== next.process.name) {
    details.push({ kind: 'renamed', text: t('ops.renamedProcess', { from: prev.process.name, to: next.process.name }) });
  }
  if (prev.process.kind !== next.process.kind) {
    details.push({ kind: 'other', text: t('ops.processKind', { kind: next.process.kind }) });
  }
  // Engine data is never listed, only that it changed.
  if (containerEngineChanged(prev, next)) details.push({ kind: 'updated', text: t('ops.engineContainers') });

  for (const op of ops) {
    if (op.kind === 'create-element') {
      details.push({ kind: 'added', text: t('ops.addedItem', { what: label(op.element) }) });
      flagElement(op.element.id);
    }
    else if (op.kind === 'remove-element') details.push({ kind: 'removed', text: t('ops.removedItem', { what: label(prevById.get(op.id)) }) });
    else if (op.kind === 'update-element') {
      const before = prevById.get(op.id);
      const after = nextById.get(op.id);
      const nameOnly = Object.keys(op.patch).every((key) => key === 'name');
      const engineOnly = Object.keys(op.patch).every((key) => key === 'ext');
      details.push(
        nameOnly && before && after
          ? { kind: 'renamed', text: t('ops.renamedItem', { kind: kindLabel(after.type), from: before.name || before.id, to: after.name || after.id }) }
          : { kind: 'updated', text: t(engineOnly ? 'ops.engineChanged' : 'ops.updatedItem', { what: label(after) }) },
      );
      flagElement(op.id);
    }
    else if (op.kind === 'create-flow') {
      details.push({ kind: 'added', text: t('ops.addedItem', { what: connection(op.flow) }) });
      flagFlow(op.flow.id);
    }
    else if (op.kind === 'remove-flow') details.push({ kind: 'removed', text: t('ops.removedItem', { what: flowLabel(op.id) }) });
    else if (op.kind === 'update-flow') {
      const engineOnly = Object.keys(op.patch).every((key) => key === 'ext');
      details.push({ kind: 'updated', text: t(engineOnly ? 'ops.engineChanged' : 'ops.updatedItem', { what: flowLabel(op.id) }) });
      flagFlow(op.id);
    }
  }
  // First, so neither the line cap nor the collapsed list hides it.
  const review = reviewLine(reviewed);
  return review ? [review, ...details] : details;
}

// `max` caps the lines; the rest collapse into one "+N more" line.
export function describeOps(
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
  max = 8,
): string[] {
  const lines = collectChanges(prev, next, ops).map((item) => item.text);
  return lines.length > max
    ? [...lines.slice(0, max), t('ops.more', { n: lines.length - max })]
    : lines;
}

const SUMMARY_ITEMS = 3;

// The change list as data: the chat shows it as a list with an icon per kind.
// Lane moves and reorders have no line of their own, so they fall back to a generic one.
export function describeChanges(
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
  hasContainerChange: boolean,
): ChangeItem[] {
  const items = collectChanges(prev, next, ops);
  return items.length > 0 || !hasContainerChange
    ? items
    : [{ kind: 'other', text: t('ops.containersLayout') }];
}

// One reply line: the first few changes by name, then a count of the rest.
export function changedSummary(
  prev: RichGraph,
  next: RichGraph,
  ops: GraphOp[],
  hasContainerChange: boolean,
): string | undefined {
  const items = describeChanges(prev, next, ops, hasContainerChange).map((item) => item.text);
  if (items.length === 0) return undefined;
  const shown = items.slice(0, SUMMARY_ITEMS).join(', ');
  return items.length > SUMMARY_ITEMS
    ? t('chat.changedMore', { items: shown, n: items.length - SUMMARY_ITEMS })
    : t('chat.changed', { items: shown });
}

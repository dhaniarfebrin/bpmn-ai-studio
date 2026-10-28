import type { GraphOp } from '@/lib/graphDiff';
import type { RichGraph } from '@/lib/richGraphSchema';
import { kindLabel } from '@/lib/friendlyMessages';
import { t } from '@/i18n';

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

export function describeOps(prev: RichGraph, next: RichGraph, ops: GraphOp[]): string[] {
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
  const details: string[] = [];

  // Pools and lanes are outside GraphOp. A structural review must name them,
  // otherwise a lane-only change looks like an unrelated element update.
  const prevPools = new Map((prev.pools ?? []).map((pool) => [pool.id, pool] as const));
  const nextPools = new Map((next.pools ?? []).map((pool) => [pool.id, pool] as const));
  for (const pool of nextPools.values()) {
    if (!prevPools.has(pool.id)) details.push(t('ops.addedPool', { name: pool.name || pool.id }));
  }
  for (const pool of prevPools.values()) {
    if (!nextPools.has(pool.id)) details.push(t('ops.removedPool', { name: pool.name || pool.id }));
  }
  const prevLanes = new Map((prev.lanes ?? []).map((lane) => [lane.id, lane] as const));
  const nextLanes = new Map((next.lanes ?? []).map((lane) => [lane.id, lane] as const));
  for (const lane of nextLanes.values()) {
    const previous = prevLanes.get(lane.id);
    if (!previous) details.push(t('ops.addedLane', { name: lane.name || lane.id }));
    else if (previous.name !== lane.name) details.push(t('ops.renamedLane', { from: previous.name || previous.id, to: lane.name || lane.id }));
  }
  for (const lane of prevLanes.values()) {
    if (!nextLanes.has(lane.id)) details.push(t('ops.removedLane', { name: lane.name || lane.id }));
  }
  if (prev.process.kind !== next.process.kind) {
    details.push(t('ops.processKind', { kind: next.process.kind }));
  }

  for (const op of ops) {
    if (op.kind === 'create-element') details.push(t('ops.addedItem', { what: label(op.element) }));
    else if (op.kind === 'remove-element') details.push(t('ops.removedItem', { what: label(prevById.get(op.id)) }));
    else if (op.kind === 'update-element') details.push(t('ops.updatedItem', { what: label(nextById.get(op.id)) }));
    else if (op.kind === 'create-flow') details.push(t('ops.addedItem', { what: connection(op.flow) }));
    else if (op.kind === 'remove-flow') details.push(t('ops.removedItem', { what: flowLabel(op.id) }));
    else if (op.kind === 'update-flow') details.push(t('ops.updatedItem', { what: flowLabel(op.id) }));
  }
  const MAX = 8;
  return details.length > MAX
    ? [...details.slice(0, MAX), t('ops.more', { n: details.length - MAX })]
    : details;
}

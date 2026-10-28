import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';

export type GraphOp =
  | { kind: 'create-element'; element: RichGraphElement }
  | { kind: 'remove-element'; id: string }
  | { kind: 'update-element'; id: string; patch: Partial<RichGraphElement> }
  | { kind: 'create-flow'; flow: RichGraphFlow }
  | { kind: 'remove-flow'; id: string }
  | { kind: 'update-flow'; id: string; patch: Partial<RichGraphFlow> };

// Fields whose change is meaningful for rendering/re-import. `meta`, `description`
// and `layout` are deliberately ignored: they must never cause a re-render.
const ELEMENT_FIELDS = [
  'type',
  'name',
  'label',
  'laneId',
  'attributes',
  'eventDefinition',
  'timer',
  'loop',
  'text',
  'linkName',
  'group',
  'subprocessId',
  'triggeredByEvent',
  'calledElement',
  'isForCompensation',
  'transaction',
  'attachedTo',
  'cancelActivity',
] as const;
const FLOW_FIELDS = ['from', 'to', 'kind', 'label', 'condition', 'default'] as const;

// Canonical form so arrays/records compare by value, not identity.
export function canonical(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
    .join(',')}}`;
}

// Field list is dynamic (some keys are optional on the inferred type), so index reads
// go through one named record cast instead of scattering unchecked accesses.
function diffFields(a: object, b: object, fields: readonly string[]): Record<string, unknown> {
  const prevRecord = a as Record<string, unknown>;
  const nextRecord = b as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const field of fields) {
    const prevValue = prevRecord[field];
    const nextValue = nextRecord[field];
    if (canonical(prevValue) !== canonical(nextValue)) patch[field] = nextValue;
  }
  return patch;
}

function crossPool(flow: RichGraphFlow, graph: RichGraph): boolean {
  const lanePool = new Map<string, string | undefined>();
  for (const lane of graph.lanes ?? []) lanePool.set(lane.id, lane.poolId);
  const elementLane = new Map<string, string | undefined>();
  for (const element of graph.elements) elementLane.set(element.id, element.laneId);
  const poolOf = (elementId: string): string | undefined => {
    const laneId = elementLane.get(elementId);
    return laneId === undefined ? undefined : lanePool.get(laneId);
  };
  return poolOf(flow.from) !== poolOf(flow.to);
}

// graphToXml sorts lanes by `order`, so their position in the array is not
// meaningful: compare them by (poolId, order, id).
function sortedLanes(graph: RichGraph) {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...(graph.lanes ?? [])].sort(
    (a, b) => cmp(a.poolId ?? '', b.poolId ?? '') || a.order - b.order || cmp(a.id, b.id),
  );
}

export function diffGraphs(
  prev: RichGraph,
  next: RichGraph,
): { ops: GraphOp[]; structural: boolean; containersChanged: boolean } {
  const prevElements = new Map(prev.elements.map((element) => [element.id, element]));
  const nextElements = new Map(next.elements.map((element) => [element.id, element]));
  const prevFlows = new Map(prev.flows.map((flow) => [flow.id, flow]));
  const nextFlows = new Map(next.flows.map((flow) => [flow.id, flow]));

  const createdElements = [...nextElements.values()]
    .filter((element) => !prevElements.has(element.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const removedElements = [...prevElements.values()]
    .filter((element) => !nextElements.has(element.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const updatedElements: { id: string; patch: Partial<RichGraphElement> }[] = [];
  for (const [id, element] of nextElements) {
    const previous = prevElements.get(id);
    if (!previous) continue;
    const patch = diffFields(previous, element, ELEMENT_FIELDS) as Partial<RichGraphElement>;
    if (Object.keys(patch).length > 0) updatedElements.push({ id, patch });
  }
  updatedElements.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const createdFlows = [...nextFlows.values()]
    .filter((flow) => !prevFlows.has(flow.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const removedFlows = [...prevFlows.values()]
    .filter((flow) => !nextFlows.has(flow.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const updatedFlows: { id: string; patch: Partial<RichGraphFlow> }[] = [];
  for (const [id, flow] of nextFlows) {
    const previous = prevFlows.get(id);
    if (!previous) continue;
    const patch = diffFields(previous, flow, FLOW_FIELDS) as Partial<RichGraphFlow>;
    if (Object.keys(patch).length > 0) updatedFlows.push({ id, patch });
  }
  updatedFlows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const changedElementCount =
    createdElements.length + removedElements.length + updatedElements.length;
  const structural =
    canonical((prev.pools ?? []).map((pool) => [pool.id, pool.blackBox === true])) !==
      canonical((next.pools ?? []).map((pool) => [pool.id, pool.blackBox === true])) ||
    canonical(sortedLanes(prev).map((lane) => lane.id)) !==
      canonical(sortedLanes(next).map((lane) => lane.id)) ||
    prev.process.kind !== next.process.kind ||
    createdFlows.some((flow) => crossPool(flow, next)) ||
    removedFlows.some((flow) => crossPool(flow, prev)) ||
    changedElementCount > prev.elements.length * 0.3;

  const ops: GraphOp[] = [
    ...removedFlows.map((flow): GraphOp => ({ kind: 'remove-flow', id: flow.id })),
    ...removedElements.map((element): GraphOp => ({ kind: 'remove-element', id: element.id })),
    ...updatedElements.map(
      ({ id, patch }): GraphOp => ({ kind: 'update-element', id, patch }),
    ),
    ...createdElements.map((element): GraphOp => ({ kind: 'create-element', element })),
    ...createdFlows.map((flow): GraphOp => ({ kind: 'create-flow', flow })),
    ...updatedFlows.map(({ id, patch }): GraphOp => ({ kind: 'update-flow', id, patch })),
  ];

  return { ops, structural, containersChanged: !sameContainers(prev, next) };
}

// Pools, lanes and process identity are outside GraphOp: a change to any of
// them must take the full re-import path. When they match, element/flow ops can
// be replayed incrementally without losing unrelated manual canvas edits.
// Only fields the canvas renders count; descriptions and roles never re-render.
// The process name renders only without pools (the pool name wins otherwise).
// Without names the key is the container structure: renaming keeps every shape
// where it is, so manual positions can be restored after the re-render.
function containerKey(graph: RichGraph, withNames: boolean): string {
  const name = (value: string) => (withNames ? value : undefined);
  const hasPools = (graph.pools ?? []).length > 0;
  return canonical({
    pools: (graph.pools ?? []).map((pool) => ({
      id: pool.id,
      name: name(pool.name),
      blackBox: pool.blackBox === true,
    })),
    lanes: sortedLanes(graph).map((lane) => ({
      id: lane.id,
      name: name(lane.name),
      order: lane.order,
      poolId: lane.poolId,
      parentLaneId: lane.parentLaneId,
    })),
    process: {
      id: graph.process.id,
      name: hasPools ? undefined : name(graph.process.name),
      kind: graph.process.kind,
    },
  });
}

export function sameContainers(prev: RichGraph, next: RichGraph): boolean {
  return containerKey(prev, true) === containerKey(next, true);
}

export function sameContainerStructure(prev: RichGraph, next: RichGraph): boolean {
  return containerKey(prev, false) === containerKey(next, false);
}

// diffGraphs ignores fields that never render (descriptions, roles, goals).
// Those are still real edits, so compare everything the model can edit. The
// model's own summary (`description`) is not content.
export function sameEditableContent(a: RichGraph, b: RichGraph): boolean {
  try {
    const key = (g: RichGraph) =>
      canonical(JSON.parse(JSON.stringify({ ...stripForEdit(g), description: '' })));
    return key(a) === key(b);
  } catch {
    return false;
  }
}

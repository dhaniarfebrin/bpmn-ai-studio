import { resolveContainerIds } from './containerIds';
import { canonicalExt, sameEngineData } from './extDigest';
import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';
import { ROOT_LISTS } from './rootElements';

export type GraphOp =
  | { kind: 'create-element'; element: RichGraphElement }
  | { kind: 'remove-element'; id: string }
  | { kind: 'update-element'; id: string; patch: Partial<RichGraphElement> }
  | { kind: 'create-flow'; flow: RichGraphFlow }
  | { kind: 'remove-flow'; id: string }
  | { kind: 'update-flow'; id: string; patch: Partial<RichGraphFlow> };

// Fields whose change is meaningful for rendering/re-import. `meta` and `layout` are deliberately
// ignored: they must never cause a re-render. `description` is the element's documentation.
// `ext` (engine data) is compared as data, never described: a summary says "engine settings
// changed", not what they hold.
const ELEMENT_FIELDS = [
  'type',
  'name',
  'label',
  'description',
  'laneId',
  'attributes',
  'eventDefinition',
  'ref',
  'script',
  'scriptFormat',
  'isInterrupting',
  'instantiate',
  'eventGatewayType',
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
  'ext',
] as const;
const FLOW_FIELDS = ['from', 'to', 'kind', 'label', 'description', 'ref', 'condition', 'default', 'ext'] as const;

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
    // An absent ext and an empty one are the same data.
    const key = field === 'ext' ? canonicalExt : canonical;
    if (key(prevValue) !== key(nextValue)) patch[field] = nextValue;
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

/**
 * Whether `next` only grows `prev`: new elements and flows, flows rebuilt to take a step in between, an element renamed.
 * Nothing existing is removed or retyped, no container changes, and every old connection (a to b) still holds as a path
 * in `next`. A removed flow that carried a label, a condition or the default mark is a change of meaning, not an insertion.
 */
export function isInsertionOnly(prev: RichGraph, next: RichGraph, diff: ReturnType<typeof diffGraphs>): boolean {
  if (diff.containersChanged) return false;
  const nextFlowIds = new Set(next.flows.map((flow) => flow.id));
  for (const op of diff.ops) {
    if (op.kind === 'remove-element') return false;
    if (op.kind === 'update-element' && Object.keys(op.patch).some((key) => key !== 'name')) return false;
    if (op.kind === 'update-flow' && Object.keys(op.patch).some((key) => key !== 'from' && key !== 'to')) return false;
  }
  for (const flow of prev.flows) {
    const gone = !nextFlowIds.has(flow.id);
    if (gone && (flow.label || flow.condition || flow.default)) return false;
  }
  const out = new Map<string, string[]>();
  for (const flow of next.flows) out.set(flow.from, [...(out.get(flow.from) ?? []), flow.to]);
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set([from]);
    const queue = [from];
    for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
      for (const target of out.get(node) ?? []) {
        if (target === to) return true;
        if (!seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
      }
    }
    return false;
  };
  return prev.flows.every((flow) => reaches(flow.from, flow.to));
}

// Engine data of the containers (the process, its pools and lanes, the collaboration, the
// definitions): no GraphOp carries it, so a change takes the full path like any container change.
function containerEngineKey(graph: RichGraph): string {
  // Only containers that hold data count: adding a pool or lane is a structure change, not an engine one.
  const holding = <T extends { id: string }>(items: T[], data: (item: T) => unknown) =>
    items.flatMap((item) => (canonicalExt(data(item)) === '' ? [] : [{ id: item.id, data: data(item) }]));
  return canonicalExt({
    collaboration: graph.collaborationExt,
    process: graph.process.ext,
    pools: holding(graph.pools ?? [], (pool) => ({ ext: pool.ext, processExt: pool.processExt })),
    lanes: holding(sortedLanes(graph), (lane) => lane.ext),
    roots: ROOT_LISTS.map(({ key }) => holding(graph[key] ?? [], (root) => root.ext)),
    definitions: graph.definitions,
    docAttrs: graph.docAttrs,
    target: graph.target === 'none' ? undefined : graph.target,
  });
}

/** True when only the engine data of pools, lanes, process or definitions differs. */
export function containerEngineChanged(prev: RichGraph, next: RichGraph): boolean {
  return containerEngineKey(prev) !== containerEngineKey(next);
}

// Pools, lanes and process identity are outside GraphOp: a change to any of
// them must take the full re-import path. When they match, element/flow ops can
// be replayed incrementally without losing unrelated manual canvas edits.
// Only fields the canvas renders count; roles never re-render. Descriptions of containers are
// documentation, so like names they are only in the key with names (they never move a shape).
// The process name renders only without pools (the pool name wins otherwise).
// Without names the key is the container structure: renaming keeps every shape
// where it is, so manual positions can be restored after the re-render.
// The ids the engine knows the processes by and the containers' engine data are part of the
// identity: they never move a shape, so both keys carry them. A process id is the one the renderer
// writes (resolveContainerIds), so a graph that has none yet equals the canvas that shows the id
// the renderer gave it.
function containerKey(graph: RichGraph, withNames: boolean): string {
  const name = (value: string) => (withNames ? value : undefined);
  const hasPools = (graph.pools ?? []).length > 0;
  const ids = resolveContainerIds(graph);
  return canonical({
    pools: (graph.pools ?? []).map((pool, i) => ({
      id: pool.id,
      name: name(pool.name),
      blackBox: pool.blackBox === true,
      processId: ids.processes[i],
      description: name(pool.description ?? ''),
    })),
    lanes: sortedLanes(graph).map((lane) => ({
      id: lane.id,
      name: name(lane.name),
      order: lane.order,
      poolId: lane.poolId,
      parentLaneId: lane.parentLaneId,
      description: name(lane.description ?? ''),
    })),
    // Root elements are shared by every shape that points to one: an edit to them is a container edit.
    roots: ROOT_LISTS.map(({ key }) =>
      (graph[key] ?? []).map((root) => ({ id: root.id, name: name(root.name), code: name((root as { code?: string }).code ?? '') })),
    ),
    process: {
      id: graph.process.id,
      name: hasPools ? undefined : name(graph.process.name),
      description: name(graph.process.description ?? ''),
      kind: graph.process.kind,
      processId: hasPools ? undefined : ids.process,
    },
    engine: containerEngineKey(graph),
  });
}

export function sameContainers(prev: RichGraph, next: RichGraph): boolean {
  return containerKey(prev, true) === containerKey(next, true);
}

export function sameContainerStructure(prev: RichGraph, next: RichGraph): boolean {
  return containerKey(prev, false) === containerKey(next, false);
}

// diffGraphs ignores fields that never render (roles, goals).
// Those are still real edits, so compare everything the model can edit. The
// model's own summary (`description`) is not content.
// stripForEdit drops the engine data, which is an edit too when it differs: an edit that only
// changes it is not "no change". A merge that only gives it back leaves the digest as it was.
export function sameEditableContent(a: RichGraph, b: RichGraph): boolean {
  try {
    const key = (g: RichGraph) =>
      canonical(JSON.parse(JSON.stringify({ ...stripForEdit(g), description: '' })));
    return key(a) === key(b) && sameEngineData(a, b);
  } catch {
    return false;
  }
}

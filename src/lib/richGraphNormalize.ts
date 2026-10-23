import type { RichGraph } from './richGraphSchema';

export interface NormalizeWarning {
  code: string;
  message: string;
}

function nextFreeId(base: string, used: Set<string>): string {
  let n = 2;
  while (used.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function normalizeRichGraph(g: RichGraph): { graph: RichGraph; warnings: NormalizeWarning[] } {
  const graph = structuredClone(g);
  const warnings: NormalizeWarning[] = [];

  // 1. Lane renumber: deterministic sort, then dense order by index.
  const orderedLanes = [...(graph.lanes ?? [])].sort((a, b) =>
    a.order !== b.order ? a.order - b.order : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  if (orderedLanes.length > 0) {
    orderedLanes.forEach((lane, index) => {
      if (lane.order !== index) {
        warnings.push({
          code: 'lane-order',
          message: `lane ${lane.id}: order ${lane.order} -> ${index}`,
        });
        lane.order = index;
      }
    });
    graph.lanes = orderedLanes;
  }

  // 2 + 3. Orphan and missing lanes point at the lowest-order lane.
  const laneIds = new Set(orderedLanes.map((lane) => lane.id));
  const leadLaneId = orderedLanes[0]?.id;
  for (const element of graph.elements) {
    if (element.laneId === undefined) {
      if (leadLaneId !== undefined) {
        element.laneId = leadLaneId;
        warnings.push({
          code: 'missing-lane',
          message: `element ${element.id}: no laneId, assigned ${leadLaneId}`,
        });
      }
      continue;
    }
    if (laneIds.has(element.laneId)) continue;
    if (leadLaneId !== undefined) {
      warnings.push({
        code: 'orphan-lane',
        message: `element ${element.id}: laneId ${element.laneId} missing, assigned ${leadLaneId}`,
      });
      element.laneId = leadLaneId;
    } else {
      warnings.push({
        code: 'orphan-lane',
        message: `element ${element.id}: laneId ${element.laneId} missing, removed`,
      });
      delete element.laneId;
    }
  }

  // 4. Dangling flows: both endpoints must be element ids.
  const elementIds = new Set(graph.elements.map((element) => element.id));
  graph.flows = graph.flows.filter((flow) => {
    if (elementIds.has(flow.from) && elementIds.has(flow.to)) return true;
    warnings.push({
      code: 'dangling-flow',
      message: `flow ${flow.id}: endpoint ${elementIds.has(flow.from) ? flow.to : flow.from} is not an element`,
    });
    return false;
  });

  // 5. Duplicate ids: first occurrence keeps its id, later ones get _2, _3, ...
  const used = new Set<string>();
  for (const element of graph.elements) used.add(element.id);
  for (const flow of graph.flows) used.add(flow.id);
  for (const lane of graph.lanes ?? []) used.add(lane.id);
  for (const pool of graph.pools ?? []) used.add(pool.id);
  const claimed = new Set<string>();

  const claim = (id: string, label: string): string => {
    if (!claimed.has(id)) {
      claimed.add(id);
      return id;
    }
    const next = nextFreeId(id, used);
    used.add(next);
    claimed.add(next);
    warnings.push({ code: 'duplicate-id', message: `${label} ${id} renamed to ${next}` });
    return next;
  };

  const elementRenames: Array<{ from: string; to: string }> = [];
  for (const element of graph.elements) {
    const next = claim(element.id, 'element');
    if (next !== element.id) {
      elementRenames.push({ from: element.id, to: next });
      element.id = next;
    }
  }
  for (const flow of graph.flows) flow.id = claim(flow.id, 'flow');
  for (const lane of graph.lanes ?? []) lane.id = claim(lane.id, 'lane');
  for (const pool of graph.pools ?? []) pool.id = claim(pool.id, 'pool');

  // Rewrite flow endpoints only when the old element id is no longer in use.
  const retained = new Set(graph.elements.map((element) => element.id));
  const rewrites = new Map<string, string>();
  for (const rename of elementRenames) {
    if (!retained.has(rename.from)) rewrites.set(rename.from, rename.to);
  }
  for (const flow of graph.flows) {
    const from = rewrites.get(flow.from);
    if (from !== undefined) flow.from = from;
    const to = rewrites.get(flow.to);
    if (to !== undefined) flow.to = to;
  }

  // 6. Pools imply a collaboration.
  if ((graph.pools?.length ?? 0) > 0 && graph.process.kind !== 'collaboration') {
    warnings.push({
      code: 'kind-fix',
      message: `process ${graph.process.id}: kind ${graph.process.kind} -> collaboration`,
    });
    graph.process.kind = 'collaboration';
  }

  return { graph, warnings };
}

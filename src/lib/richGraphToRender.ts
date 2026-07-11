import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import type { RenderGraph } from './graphToXml';
import { normalizeCoords } from './coordSystem';

// Auto-layout config for elements missing `layout.center`.
const AUTO_X_STEP = 3;    // grid units between sequential elements
const AUTO_X_START = 2;   // first x
const LANE_Y_MULT = 4;    // lane band = order * 4 + 2 (matches system prompt rule)
const LANE_Y_OFFSET = 2;

type Center = { x: number; y: number };

function laneYFromOrder(order: number): number {
  return order * LANE_Y_MULT + LANE_Y_OFFSET;
}

// Kahn-style ordering by flow topology. Elements not reached fall back to array order.
function topologicalOrder(elementIds: string[], flows: RichGraphFlow[]): string[] {
  const inSet = new Set(elementIds);
  const inDeg = new Map<string, number>();
  const outAdj = new Map<string, string[]>();
  for (const id of elementIds) {
    inDeg.set(id, 0);
    outAdj.set(id, []);
  }
  for (const f of flows) {
    if (!inSet.has(f.from) || !inSet.has(f.to)) continue;
    inDeg.set(f.to, (inDeg.get(f.to) ?? 0) + 1);
    outAdj.get(f.from)!.push(f.to);
  }

  const queue: string[] = elementIds.filter(id => (inDeg.get(id) ?? 0) === 0);
  const order: string[] = [];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const nxt of outAdj.get(id) ?? []) {
      inDeg.set(nxt, (inDeg.get(nxt) ?? 0) - 1);
      if ((inDeg.get(nxt) ?? 0) === 0) queue.push(nxt);
    }
  }
  // Append leftover (cycles or disconnected) preserving original order
  for (const id of elementIds) if (!seen.has(id)) order.push(id);
  return order;
}

// Compute a fallback center for elements missing `layout`.
// Groups by laneId; sorts topologically; assigns x via step, y via lane order.
function autoLayoutCenters(
  elements: RichGraphElement[],
  flows: RichGraphFlow[],
  laneOrderMap: Map<string, number>,
): Map<string, Center> {
  // Group by laneId (or __none__)
  const groups = new Map<string, string[]>();
  for (const el of elements) {
    const key = el.laneId ?? '__none__';
    const arr = groups.get(key) ?? [];
    arr.push(el.id);
    groups.set(key, arr);
  }

  const centers = new Map<string, Center>();
  for (const [laneKey, ids] of groups) {
    const ordered = topologicalOrder(ids, flows);
    const y = laneKey === '__none__' ? LANE_Y_OFFSET : (laneYFromOrder(laneOrderMap.get(laneKey) ?? 0));
    ordered.forEach((id, i) => {
      centers.set(id, { x: AUTO_X_START + i * AUTO_X_STEP, y });
    });
  }
  return centers;
}

export function richGraphToRenderGraph(rich: RichGraph): RenderGraph {
  const laneOrderMap = new Map<string, number>();
  for (const lane of rich.lanes ?? []) laneOrderMap.set(lane.id, lane.order);

  // Determine which elements need auto-layout
  const missingLayout = rich.elements.filter(el => !el.layout);
  const autoCenters = missingLayout.length
    ? autoLayoutCenters(rich.elements, rich.flows, laneOrderMap)
    : new Map<string, Center>();

  const rawNodes = rich.elements.map(el => ({
    id: el.id,
    type: el.type,
    name: el.label ?? el.name,
    laneId: el.laneId,
    center: el.layout?.center ?? autoCenters.get(el.id) ?? { x: AUTO_X_START, y: LANE_Y_OFFSET },
    scale: el.layout?.scale ?? 1,
  }));

  // Enforce lane y-rule for elements that have a lane but a wrong y band
  const bandOK = (y: number, order: number) => {
    const band = laneYFromOrder(order);
    return Math.abs(y - band) <= 1;
  };
  const clamped = rawNodes.map(n => {
    if (!n.laneId) return n;
    const order = laneOrderMap.get(n.laneId);
    if (order === undefined) return n;
    if (bandOK(n.center.y, order)) return n;
    return { ...n, center: { x: n.center.x, y: laneYFromOrder(order) } };
  });

  const normalized = normalizeCoords(clamped);

  const flows: RenderGraph['flows'] = rich.flows.map(f => ({
    id: f.id,
    from: f.from,
    to: f.to,
    kind: f.kind,
    label: f.label,
  }));

  const hasCollaboration = rich.process.kind === 'collaboration' || (rich.pools?.length ?? 0) > 0;

  return {
    processName: rich.process.name,
    hasCollaboration,
    pools: (rich.pools ?? []).map(p => ({ id: p.id, name: p.name })),
    lanes: (rich.lanes ?? []).map(l => ({ id: l.id, name: l.name, order: l.order })),
    nodes: normalized,
    flows,
  };
}

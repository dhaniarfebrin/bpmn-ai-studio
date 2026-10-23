import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import type { RenderGraph } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';

const X_START = 2;
const X_STEP = 3;
const LANE_Y_MULT = 4;
const LANE_Y_OFFSET = 2;
const GATEWAY_X_STEP = 3;
const COLLISION_X_STEP = 2;

const GATEWAY_TYPES: Record<string, true> = { 'bpmn:ExclusiveGateway': true, 'bpmn:ParallelGateway': true };
const ERROR_RE = /reject|error|cancel|fail|invalid|tolak|batal/i;

type Center = { x: number; y: number };

// Kahn topological sort over flows internal to `ids`; queue and leftovers sorted by id.
function topologicalOrder(ids: string[], flows: RichGraphFlow[]): string[] {
  const inSet = new Set(ids);
  const inDeg = new Map<string, number>();
  const outAdj = new Map<string, string[]>();
  for (const id of ids) {
    inDeg.set(id, 0);
    outAdj.set(id, []);
  }
  for (const f of flows) {
    if (!inSet.has(f.from) || !inSet.has(f.to)) continue;
    inDeg.set(f.to, inDeg.get(f.to)! + 1);
    outAdj.get(f.from)!.push(f.to);
  }

  const queue = ids.filter(id => inDeg.get(id) === 0).sort();
  const order: string[] = [];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    for (const nxt of outAdj.get(id)!) {
      inDeg.set(nxt, inDeg.get(nxt)! - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
    queue.sort();
  }
  for (const id of ids.filter(id => !seen.has(id)).sort()) order.push(id);
  return order;
}

export function richGraphToRenderGraph(rich: RichGraph): RenderGraph {
  const { graph: g } = normalizeRichGraph(rich);

  const laneOrderMap = new Map<string, number>();
  for (const lane of g.lanes ?? []) laneOrderMap.set(lane.id, lane.order);

  const elementById = new Map<string, RichGraphElement>();
  for (const el of g.elements) elementById.set(el.id, el);

  // Group by lane (or a single no-lane group); x from topology inside each group.
  const groups = new Map<string, string[]>();
  for (const el of g.elements) {
    const key = el.laneId ?? '__none__';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(el.id);
  }

  const pos = new Map<string, Center>();
  for (const key of [...groups.keys()].sort()) {
    const ids = groups.get(key)!;
    const y = key === '__none__' ? LANE_Y_OFFSET : (laneOrderMap.get(key) ?? 0) * LANE_Y_MULT + LANE_Y_OFFSET;
    topologicalOrder(ids, g.flows).forEach((id, i) => {
      pos.set(id, { x: X_START + i * X_STEP, y });
    });
  }

  // Gateway overrides: ascending flow id, first writer wins per target.
  const claimed = new Set<string>();
  const errorCount = new Map<string, number>();
  const sortedFlows = [...g.flows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const f of sortedFlows) {
    const gw = elementById.get(f.from);
    if (!gw || !GATEWAY_TYPES[gw.type]) continue;
    const gwPos = pos.get(gw.id);
    const target = pos.get(f.to);
    if (!gwPos || !target) continue;
    const isError = ERROR_RE.test(f.label ?? '') || ERROR_RE.test(f.condition ?? '');
    const i = errorCount.get(gw.id) ?? 0;
    if (isError) errorCount.set(gw.id, i + 1);
    if (claimed.has(f.to)) continue;
    if (isError) {
      // Lane rows are single-band: moving a branch down would land in the next lane's
      // band and stretch this lane. Keep the lane-derived y, shift right instead.
      pos.set(f.to, { x: gwPos.x + GATEWAY_X_STEP * (2 + i), y: target.y });
    } else {
      // Same rule as the error branch: the lane owns y, the gateway only owns x.
      pos.set(f.to, { x: gwPos.x + GATEWAY_X_STEP, y: target.y });
    }
    claimed.add(f.to);
  }

  // Collision fix: later id (ascending) shifts right by 2 per collision.
  const occupied = new Set<string>();
  for (const id of [...pos.keys()].sort()) {
    const p = pos.get(id)!;
    while (occupied.has(`${p.x},${p.y}`)) p.x += COLLISION_X_STEP;
    occupied.add(`${p.x},${p.y}`);
  }

  const flows: RenderGraph['flows'] = g.flows.map(f => ({
    id: f.id,
    from: f.from,
    to: f.to,
    kind: f.kind,
    label: f.label,
  }));

  const hasCollaboration = g.process.kind === 'collaboration' || (g.pools?.length ?? 0) > 0;

  return {
    processName: g.process.name,
    hasCollaboration,
    pools: (g.pools ?? []).map(p => ({ id: p.id, name: p.name })),
    lanes: (g.lanes ?? []).map(l => ({ id: l.id, name: l.name, order: l.order })),
    nodes: g.elements.map(el => ({
      id: el.id,
      type: el.type,
      name: el.label ?? el.name,
      laneId: el.laneId,
      center: pos.get(el.id) ?? { x: X_START, y: LANE_Y_OFFSET },
      scale: 1,
    })),
    flows,
  };
}

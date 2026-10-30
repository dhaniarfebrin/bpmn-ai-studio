import type { RichGraph, RichGraphElement, RichGraphFlow } from './richGraphSchema';
import type { RenderGraph } from './graphToXml';
import { resolveContainerIds } from './containerIds';
import { normalizeRichGraph } from './richGraphNormalize';

const X_START = 2;
const X_STEP = 3;
const LANE_Y_MULT = 4;
const LANE_Y_OFFSET = 2;
const GATEWAY_X_STEP = 3;
const COLLISION_X_STEP = 2;

const GATEWAY_TYPES: Record<string, true> = {
  'bpmn:ExclusiveGateway': true,
  'bpmn:InclusiveGateway': true,
  'bpmn:ComplexGateway': true,
  'bpmn:ParallelGateway': true,
};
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

  const lanes = g.lanes ?? [];

  // Normalized lanes are already parent-first and grouped by pool. Use that
  // flattening as the row index so nested lanes do not collide with their parent.
  // A black-box pool owns one row of its own, so the lanes of later pools sit one row lower.
  const laneRowById = new Map<string, number>();
  const blackBoxBefore = new Map<string, number>();
  let boxes = 0;
  for (const pool of g.pools ?? []) {
    if (pool.blackBox) boxes += 1;
    else blackBoxBefore.set(pool.id, boxes);
  }
  lanes.forEach((lane, index) => {
    laneRowById.set(lane.id, index + (lane.poolId === undefined ? 0 : (blackBoxBefore.get(lane.poolId) ?? 0)));
  });
  const laneY = (laneId: string | undefined): number => {
    if (laneId === undefined) return LANE_Y_OFFSET;
    const row = laneRowById.get(laneId);
    return row === undefined ? LANE_Y_OFFSET : row * LANE_Y_MULT + LANE_Y_OFFSET;
  };

  const elementById = new Map<string, RichGraphElement>();
  for (const el of g.elements) elementById.set(el.id, el);

  // Group by lane (or a single no-lane group); x from topology inside each group.
  // Boundary events and subprocess children are placed after this pass, so they
  // never consume a column.
  const groups = new Map<string, string[]>();
  for (const el of g.elements) {
    if (el.attachedTo !== undefined || el.subprocessId !== undefined) continue;
    const key = el.laneId ?? '__none__';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(el.id);
  }

  const pos = new Map<string, Center>();
  for (const key of [...groups.keys()].sort()) {
    const ids = groups.get(key)!;
    const y = key === '__none__' ? LANE_Y_OFFSET : laneY(key);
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

  // Subprocess children: same band as the parent, sibling i at parent.x + (i+1)*2.
  const childrenByParent = new Map<string, string[]>();
  for (const el of g.elements) {
    if (el.subprocessId === undefined) continue;
    if (!childrenByParent.has(el.subprocessId)) childrenByParent.set(el.subprocessId, []);
    childrenByParent.get(el.subprocessId)!.push(el.id);
  }
  for (const ids of childrenByParent.values()) ids.sort();

  // Fixed point so children of a nested subprocess follow their own parent.
  for (let changed = true; changed;) {
    changed = false;
    for (const [parentId, ids] of [...childrenByParent.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const parent = pos.get(parentId);
      if (!parent) continue;
      ids.forEach((id, i) => {
        if (pos.has(id)) return;
        pos.set(id, { x: parent.x + (i + 1) * COLLISION_X_STEP, y: parent.y });
        changed = true;
      });
    }
  }

  // Boundary events sit on their host; a host that never got placed falls back to
  // the lane band. Children of an unplaced parent do the same.
  for (const el of g.elements) {
    if (pos.has(el.id)) continue;
    if (el.attachedTo !== undefined) {
      const host = pos.get(el.attachedTo);
      pos.set(el.id, host ? { x: host.x, y: host.y } : { x: X_START, y: laneY(el.laneId) });
    } else if (el.subprocessId !== undefined) {
      pos.set(el.id, { x: X_START, y: laneY(el.laneId) });
    }
  }

  // Collision fix: later id (ascending) shifts right by 2 per collision.
  // Boundary events are skipped: overlapping the host is intentional.
  const occupied = new Set<string>();
  for (const id of [...pos.keys()].sort()) {
    if (elementById.get(id)?.attachedTo !== undefined) continue;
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
    description: f.description,
    ref: f.ref,
    default: f.default,
    condition: f.condition,
  }));

  const hasCollaboration = g.process.kind === 'collaboration' || (g.pools?.length ?? 0) > 0;
  const containerIds = resolveContainerIds(g);

  return {
    processName: g.process.name,
    hasCollaboration,
    processId: containerIds.process,
    processDescription: g.process.description,
    roots: {
      messages: g.messages,
      signals: g.signals,
      errors: g.errors,
      escalations: g.escalations,
    },
    pools: (g.pools ?? []).map((p, i) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      ...(p.blackBox ? { blackBox: true } : {}),
      participantId: containerIds.participants[i],
      ...(containerIds.processes[i] === undefined ? {} : { processId: containerIds.processes[i] }),
    })),
    lanes: (g.lanes ?? []).map(l => ({
      id: l.id,
      name: l.name,
      description: l.description,
      order: l.order,
      poolId: l.poolId,
      parentLaneId: l.parentLaneId,
    })),
    nodes: g.elements.map(el => ({
      id: el.id,
      type: el.type,
      name: el.label ?? el.name,
      description: el.description,
      laneId: el.laneId,
      center: pos.get(el.id) ?? { x: X_START, y: LANE_Y_OFFSET },
      scale: 1,
      eventDefinition: el.eventDefinition,
      ref: el.ref,
      script: el.script,
      scriptFormat: el.scriptFormat,
      isInterrupting: el.isInterrupting,
      instantiate: el.instantiate,
      eventGatewayType: el.eventGatewayType,
      timer: el.timer,
      loop: el.loop,
      condition: el.attributes?.condition,
      subprocessId: el.subprocessId,
      calledElement: el.calledElement,
      isForCompensation: el.isForCompensation,
      transaction: el.transaction,
      triggeredByEvent: el.triggeredByEvent,
      attachedTo: el.attachedTo,
      cancelActivity: el.cancelActivity,
      text: el.text,
      linkName: el.linkName,
      group: el.group,
    })),
    flows,
  };
}

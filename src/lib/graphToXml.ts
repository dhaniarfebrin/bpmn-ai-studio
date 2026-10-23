import type { NodeType } from './graphSchema';
import { CELL_SIZE, nodeBounds, sideAnchor, type Bounds, type Side } from './coordSystem';

const PAD = 50;
const STAGGER_PX = 12; // vertical-segment offset per parallel edge from one source
const SAME_BAND = 4;   // y distance that still counts as the same lane band
const POOL_HEADER = 30; // left vertical strip
const XMLNS = `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="http://bpmn.io/schema/bpmn"`;

// Public input type for the deterministic renderer.
// Flat: nodes carry layout only; flows are a top-level list.
export type RenderGraph = {
  processName: string;
  hasCollaboration: boolean;
  pools: { id: string; name: string }[];
  lanes: { id: string; name: string; order: number; poolId?: string }[];
  nodes: {
    id: string;
    type: NodeType;
    name?: string;
    laneId?: string;
    center: { x: number; y: number };
    scale: number;
  }[];
  flows: {
    id: string;
    from: string;
    to: string;
    kind: 'sequence' | 'message';
    label?: string;
    default?: boolean;
    condition?: string;
  }[];
};

type Edge = {
  id: string;
  sourceId: string;
  targetId: string;
  fromSide: Side;
  toSide: Side;
  stagger: number;
  label?: string;
  condition?: string;
};

function typeToXmlTag(type: string): string {
  // 'bpmn:StartEvent' → 'bpmn:startEvent'
  const colon = type.indexOf(':');
  if (colon < 0) return type.toLowerCase();
  const name = type.slice(colon + 1);
  return `${type.slice(0, colon)}:${name[0].toLowerCase()}${name.slice(1)}`;
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const OPP: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function flowsToEdges(graph: RenderGraph): Edge[] {
  const centerById = new Map<string, { x: number; y: number }>();
  for (const n of graph.nodes) centerById.set(n.id, n.center);

  // Parallel edges leaving one node stagger their vertical segment by 12px each.
  const idsBySource = new Map<string, string[]>();
  for (const f of graph.flows) {
    const arr = idsBySource.get(f.from) ?? [];
    arr.push(f.id);
    idsBySource.set(f.from, arr);
  }
  const staggerById = new Map<string, number>();
  for (const ids of idsBySource.values()) {
    ids.sort();
    ids.forEach((id, i) => staggerById.set(id, i * STAGGER_PX));
  }

  return graph.flows.map(f => {
    const src = centerById.get(f.from);
    const tgt = centerById.get(f.to);
    const sameBand = !!src && !!tgt && Math.abs(src.y - tgt.y) < SAME_BAND;
    const fromSide: Side = !src || !tgt
      ? 'right'
      : sameBand
        ? (tgt.x >= src.x ? 'right' : 'left')
        : (tgt.y > src.y ? 'bottom' : 'top');
    return {
      id: f.id,
      sourceId: f.from,
      targetId: f.to,
      fromSide,
      toSide: OPP[fromSide],
      stagger: staggerById.get(f.id) ?? 0,
      label: f.label,
      condition: f.condition,
    };
  });
}

function r(n: number) { return Math.round(n); }

function processXml(id: string, semantics: string, flows: string): string {
  return `  <bpmn:process id="${id}" isExecutable="false">
${semantics}
${flows}
  </bpmn:process>`;
}

function buildLaneSetXml(
  id: string,
  sortedLanes: { id: string; name: string }[],
  laneNodeMap: Map<string, string[]>,
): string {
  return [
    `    <bpmn:laneSet id="${id}">`,
    ...sortedLanes.map(lane => {
      const refs = (laneNodeMap.get(lane.id) ?? []).map(nodeId => `        <bpmn:flowNodeRef>${nodeId}</bpmn:flowNodeRef>`).join('\n');
      return `      <bpmn:lane id="${lane.id}"${lane.name ? ` name="${esc(lane.name)}"` : ''}>\n${refs}\n      </bpmn:lane>`;
    }),
    `    </bpmn:laneSet>`,
  ].join('\n');
}

// Participant bounds: content padded by PAD, plus the header strip on the left (and above).
function poolBoundsFor(bs: Bounds[]): Bounds {
  const src = bs.length ? bs : [{ x: 0, y: 0, width: 0, height: 0 }];
  const minX = Math.min(...src.map(b => b.x)) - PAD;
  const minY = Math.min(...src.map(b => b.y)) - PAD;
  const maxX = Math.max(...src.map(b => b.x + b.width)) + PAD;
  const maxY = Math.max(...src.map(b => b.y + b.height)) + PAD;
  return { x: minX - POOL_HEADER, y: minY - POOL_HEADER, width: maxX - minX + POOL_HEADER, height: maxY - minY + POOL_HEADER };
}

function shapeEl(shapeId: string, bpmnEl: string, b: Bounds, attrs = '') {
  return `      <bpmndi:BPMNShape id="${shapeId}" bpmnElement="${bpmnEl}"${attrs}>\n        <dc:Bounds x="${r(b.x)}" y="${r(b.y)}" width="${r(b.width)}" height="${r(b.height)}" />\n      </bpmndi:BPMNShape>`;
}

function edgeEl(edge: Edge, sb: Bounds, tb: Bounds) {
  const a1 = sideAnchor(sb, edge.fromSide);
  const a2 = sideAnchor(tb, edge.toSide);
  const horizontal = edge.fromSide === 'left' || edge.fromSide === 'right';
  // Same band: route through the horizontal midpoint. Cross band: route down/up
  // from the source anchor, staggered so parallel edges do not overlap.
  const x = horizontal ? (sb.x + sb.width / 2 + tb.x + tb.width / 2) / 2 : a1.x + edge.stagger;
  const points = [a1, { x, y: a1.y }, { x, y: a2.y }, a2];
  const waypoints = points
    .map(p => `\n        <di:waypoint x="${r(p.x)}" y="${r(p.y)}" />`)
    .join('');
  const lbl = edge.label
    ? `\n        <bpmndi:BPMNLabel><dc:Bounds x="${r((a1.x + a2.x) / 2 - 30)}" y="${r((a1.y + a2.y) / 2 - 10)}" width="60" height="20" /></bpmndi:BPMNLabel>`
    : '';
  return `      <bpmndi:BPMNEdge id="Edge_${edge.id}" bpmnElement="${edge.id}">${waypoints}${lbl}\n      </bpmndi:BPMNEdge>`;
}

function nodeSemanticXml(n: RenderGraph['nodes'][number], defaultFlowId?: string): string {
  const tag = typeToXmlTag(n.type);
  return `    <${tag} id="${n.id}"${n.name ? ` name="${esc(n.name)}"` : ''}${defaultFlowId ? ` default="${defaultFlowId}"` : ''} />`;
}

function flowSemanticXml(e: Edge, kind: 'sequence' | 'message' = 'sequence'): string {
  if (kind === 'message') {
    return `    <bpmn:messageFlow id="${e.id}" sourceRef="${e.sourceId}" targetRef="${e.targetId}"${e.label ? ` name="${esc(e.label)}"` : ''} />`;
  }
  const head = `    <bpmn:sequenceFlow id="${e.id}" sourceRef="${e.sourceId}" targetRef="${e.targetId}"${e.label ? ` name="${esc(e.label)}"` : ''}`;
  if (!e.condition) return `${head} />`;
  return `${head}>\n      <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${esc(e.condition)}</bpmn:conditionExpression>\n    </bpmn:sequenceFlow>`;
}

// Flagged flows count only when leaving a gateway; several flags resolve to the smallest id.
function defaultFlowIds(graph: RenderGraph): Map<string, string> {
  const flagged = new Map<string, string[]>();
  for (const f of graph.flows) {
    if (!f.default) continue;
    const arr = flagged.get(f.from) ?? [];
    arr.push(f.id);
    flagged.set(f.from, arr);
  }
  const out = new Map<string, string>();
  for (const n of graph.nodes) {
    if (!/Gateway$/.test(n.type)) continue;
    const ids = flagged.get(n.id);
    if (!ids || !ids.length) continue;
    out.set(n.id, [...ids].sort()[0]);
  }
  return out;
}

export function graphToXml(graph: RenderGraph): string {
  const edges = flowsToEdges(graph);
  const bmap = new Map<string, Bounds>();
  for (const n of graph.nodes) bmap.set(n.id, nodeBounds(n.type, n.center, n.scale));

  if (graph.pools.length >= 2) return buildMultiPool(graph, edges, bmap);

  const hasLanes = graph.lanes.length > 0;

  if (!hasLanes) return buildSimple(graph, edges, bmap);
  return buildWithLanes(graph, edges, bmap);
}

function buildSimple(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const processId = 'Process_1';
  const defaults = defaultFlowIds(graph);
  const semantics = graph.nodes.map(n => nodeSemanticXml(n, defaults.get(n.id))).join('\n');
  const flows = edges.map(e => flowSemanticXml(e)).join('\n');
  const shapes = graph.nodes.map(n => shapeEl(`Shape_${n.id}`, n.id, bmap.get(n.id)!)).join('\n');
  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  return wrap('', processXml(processId, semantics, flows), processId, shapes, edgesXml);
}

function computeLaneBoundaries(
  sortedLanes: { id: string }[],
  laneNodeMap: Map<string, string[]>,
  bmap: Map<string, Bounds>,
  poolContentTop: number,
  poolContentBottom: number,
): number[] {
  const content = sortedLanes.map(lane => {
    const ids = laneNodeMap.get(lane.id) ?? [];
    const arr = ids.map(id => bmap.get(id)).filter((b): b is Bounds => !!b);
    if (!arr.length) return null;
    return { minY: Math.min(...arr.map(b => b.y)), maxY: Math.max(...arr.map(b => b.y + b.height)) };
  });

  const n = sortedLanes.length;
  const boundaries: number[] = [poolContentTop];
  for (let i = 1; i < n; i++) {
    const prev = content[i - 1];
    const cur = content[i];
    const floor = boundaries[boundaries.length - 1] + 1; // lanes must keep positive height
    if (prev && cur) {
      boundaries.push(Math.max(floor, (prev.maxY + cur.minY) / 2));
    } else {
      const remaining = poolContentBottom - boundaries[boundaries.length - 1];
      boundaries.push(boundaries[boundaries.length - 1] + remaining / (n - i + 1));
    }
  }
  const last = boundaries[boundaries.length - 1];
  boundaries.push(n > 0 ? Math.max(poolContentBottom, last + 1) : poolContentBottom);
  return boundaries;
}

function buildWithLanes(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const processId = 'Process_1';
  const collabId = 'Collaboration_1';
  const participantId = 'Participant_1';
  const poolName = graph.pools[0]?.name ?? graph.processName ?? 'Process';

  const sortedLanes = [...graph.lanes].sort((a, b) => a.order - b.order);
  const laneNodeMap = new Map<string, string[]>();
  for (const n of graph.nodes) {
    if (n.laneId) {
      const arr = laneNodeMap.get(n.laneId) ?? [];
      arr.push(n.id);
      laneNodeMap.set(n.laneId, arr);
    }
  }

  // Lane semantic
  const laneSetXml = buildLaneSetXml('LaneSet_1', sortedLanes, laneNodeMap);

  const defaults = defaultFlowIds(graph);
  const semantics = [laneSetXml, ...graph.nodes.map(n => nodeSemanticXml(n, defaults.get(n.id)))].join('\n');
  const flows = edges.map(e => flowSemanticXml(e)).join('\n');

  // Pool/lane bounds
  const poolBounds = poolBoundsFor([...bmap.values()]);

  const poolContentTop = poolBounds.y + POOL_HEADER;
  const poolContentBottom = poolBounds.y + poolBounds.height;
  const laneBoundaries = computeLaneBoundaries(sortedLanes, laneNodeMap, bmap, poolContentTop, poolContentBottom);

  const laneShapes = sortedLanes.map((lane, i) => {
    const lb: Bounds = {
      x: poolBounds.x + POOL_HEADER,
      y: laneBoundaries[i],
      width: poolBounds.width - POOL_HEADER,
      height: laneBoundaries[i + 1] - laneBoundaries[i],
    };
    return shapeEl(`Shape_${lane.id}`, lane.id, lb);
  });

  const shapes = [
    shapeEl(`Shape_${participantId}`, participantId, poolBounds, ' isHorizontal="true"'),
    ...laneShapes,
    ...graph.nodes.map(n => shapeEl(`Shape_${n.id}`, n.id, bmap.get(n.id)!)),
  ].join('\n');

  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  const collab = `  <bpmn:collaboration id="${collabId}">\n    <bpmn:participant id="${participantId}" name="${esc(poolName)}" processRef="${processId}" />\n  </bpmn:collaboration>`;
  return wrap(collab, processXml(processId, semantics, flows), collabId, shapes, edgesXml);
}

// Two or more pools: one collaboration, one process per pool, cross-pool flows as message flows.
function buildMultiPool(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const collabId = 'Collaboration_1';
  const defaults = defaultFlowIds(graph);
  const laneById = new Map(graph.lanes.map(l => [l.id, l]));
  const poolIndexById = new Map(graph.pools.map((p, i) => [p.id, i + 1] as const));

  // element → pool index; unresolvable lanes fall back to Process_1
  const nodePool = new Map<string, number>();
  for (const n of graph.nodes) {
    const lane = n.laneId ? laneById.get(n.laneId) : undefined;
    nodePool.set(n.id, (lane?.poolId ? poolIndexById.get(lane.poolId) : undefined) ?? 1);
  }

  const intraByPool = new Map<number, Edge[]>();
  const messageEdges: Edge[] = [];
  for (const e of edges) {
    const sp = nodePool.get(e.sourceId);
    const tp = nodePool.get(e.targetId);
    if (sp === undefined || tp === undefined) continue;
    if (sp === tp) {
      const arr = intraByPool.get(sp) ?? [];
      arr.push(e);
      intraByPool.set(sp, arr);
    } else {
      messageEdges.push(e);
    }
  }

  const participants: string[] = [];
  const processBlocks: string[] = [];
  const participantShapes: string[] = [];
  const laneShapes: string[] = [];

  // Horizontal extent is shared so participants line up; vertical extent comes from
  // the lane bands, so a pool covers its own rows and never leaves a gap to the next.
  const allBes = graph.nodes.map(n => bmap.get(n.id)).filter((b): b is Bounds => !!b);
  const globalMinX = Math.min(...allBes.map(b => b.x)) - PAD;
  const globalMaxX = Math.max(...allBes.map(b => b.x + b.width)) + PAD;
  const LANE_BAND_PX = 4 * CELL_SIZE;
  const BAND_HALF_PX = LANE_BAND_PX / 2;

  let laneOffset = 0;
  graph.pools.forEach((pool, i) => {
    const index = i + 1;
    const processId = `Process_${index}`;
    const sortedLanes = graph.lanes
      .filter(l => (l.poolId ? l.poolId === pool.id : index === 1))
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const poolNodes = graph.nodes.filter(n => nodePool.get(n.id) === index);
    const laneNodeMap = new Map<string, string[]>();
    for (const n of poolNodes) {
      if (!n.laneId) continue;
      const arr = laneNodeMap.get(n.laneId) ?? [];
      arr.push(n.id);
      laneNodeMap.set(n.laneId, arr);
    }

    const semantics = [
      buildLaneSetXml(`LaneSet_${index}`, sortedLanes, laneNodeMap),
      ...poolNodes.map(n => nodeSemanticXml(n, defaults.get(n.id))),
    ].join('\n');
    const poolFlows = (intraByPool.get(index) ?? []).map(e => flowSemanticXml(e)).join('\n');
    processBlocks.push(processXml(processId, semantics, poolFlows));

    participants.push(
      `    <bpmn:participant id="Participant_${index}" name="${esc(pool.name)}" processRef="${processId}" />`,
    );

    const laneCount = Math.max(sortedLanes.length, 1);
    const bandTop = (laneOffset * 4 + 2) * CELL_SIZE - BAND_HALF_PX;
    const bandBottom = ((laneOffset + laneCount - 1) * 4 + 2) * CELL_SIZE + BAND_HALF_PX;
    const bounds: Bounds = {
      x: globalMinX - POOL_HEADER,
      y: Math.round(bandTop),
      width: globalMaxX - globalMinX + POOL_HEADER,
      height: Math.round(bandBottom - bandTop),
    };
    laneOffset += laneCount;
    participantShapes.push(shapeEl(`Shape_Participant_${index}`, `Participant_${index}`, bounds, ' isHorizontal="true"'));

    // Equal split: every lane in a pool gets the same height.
    const laneHeight = bounds.height / laneCount;
    sortedLanes.forEach((lane, li) => {
      laneShapes.push(shapeEl(`Shape_${lane.id}`, lane.id, {
        x: bounds.x + POOL_HEADER,
        y: Math.round(bounds.y + li * laneHeight),
        width: bounds.width - POOL_HEADER,
        height: Math.round(laneHeight),
      }));
    });
  });

  const collab = [
    `  <bpmn:collaboration id="${collabId}">`,
    ...participants,
    ...messageEdges.map(e => flowSemanticXml(e, 'message')),
    `  </bpmn:collaboration>`,
  ].join('\n');

  const shapes = [
    ...participantShapes,
    ...laneShapes,
    ...graph.nodes.map(n => shapeEl(`Shape_${n.id}`, n.id, bmap.get(n.id)!)),
  ].join('\n');

  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  return wrap(collab, processBlocks.join('\n'), collabId, shapes, edgesXml);
}

function wrap(
  collabBlock: string,
  processesXml: string,
  planeEl: string,
  shapes: string,
  edgesXml: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${XMLNS} id="Definitions_1">
${collabBlock ? collabBlock + '\n' : ''}${processesXml}
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${planeEl}">
${shapes}
${edgesXml}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}



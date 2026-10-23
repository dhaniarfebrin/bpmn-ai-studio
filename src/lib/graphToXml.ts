import type { NodeType } from './graphSchema';
import { nodeBounds, sideAnchor, type Bounds, type Side } from './coordSystem';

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
  lanes: { id: string; name: string; order: number }[];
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
    };
  });
}

function r(n: number) { return Math.round(n); }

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

function nodeSemanticXml(n: RenderGraph['nodes'][number]): string {
  const tag = typeToXmlTag(n.type);
  return `    <${tag} id="${n.id}"${n.name ? ` name="${esc(n.name)}"` : ''} />`;
}

function flowSemanticXml(e: Edge): string {
  return `    <bpmn:sequenceFlow id="${e.id}" sourceRef="${e.sourceId}" targetRef="${e.targetId}"${e.label ? ` name="${esc(e.label)}"` : ''} />`;
}

export function graphToXml(graph: RenderGraph): string {
  const edges = flowsToEdges(graph);
  const bmap = new Map<string, Bounds>();
  for (const n of graph.nodes) bmap.set(n.id, nodeBounds(n.type, n.center, n.scale));

  const hasLanes = graph.lanes.length > 0;

  if (!hasLanes) return buildSimple(graph, edges, bmap);
  return buildWithLanes(graph, edges, bmap);
}

function buildSimple(graph: RenderGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const processId = 'Process_1';
  const semantics = graph.nodes.map(nodeSemanticXml).join('\n');
  const flows = edges.map(flowSemanticXml).join('\n');
  const shapes = graph.nodes.map(n => shapeEl(`Shape_${n.id}`, n.id, bmap.get(n.id)!)).join('\n');
  const edgesXml = edges
    .map(e => { const sb = bmap.get(e.sourceId); const tb = bmap.get(e.targetId); return sb && tb ? edgeEl(e, sb, tb) : ''; })
    .filter(Boolean).join('\n');

  return wrap(processId, '', semantics, flows, processId, shapes, edgesXml);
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
  boundaries.push(poolContentBottom);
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
  const laneSetXml = [
    `    <bpmn:laneSet id="LaneSet_1">`,
    ...sortedLanes.map(lane => {
      const refs = (laneNodeMap.get(lane.id) ?? []).map(id => `        <bpmn:flowNodeRef>${id}</bpmn:flowNodeRef>`).join('\n');
      return `      <bpmn:lane id="${lane.id}"${lane.name ? ` name="${esc(lane.name)}"` : ''}>\n${refs}\n      </bpmn:lane>`;
    }),
    `    </bpmn:laneSet>`,
  ].join('\n');

  const semantics = [laneSetXml, ...graph.nodes.map(nodeSemanticXml)].join('\n');
  const flows = edges.map(flowSemanticXml).join('\n');

  // Pool/lane bounds
  const allB = [...bmap.values()];
  const minX = Math.min(...allB.map(b => b.x)) - PAD;
  const minY = Math.min(...allB.map(b => b.y)) - PAD;
  const maxX = Math.max(...allB.map(b => b.x + b.width)) + PAD;
  const maxY = Math.max(...allB.map(b => b.y + b.height)) + PAD;
  const poolBounds: Bounds = { x: minX - POOL_HEADER, y: minY - POOL_HEADER, width: maxX - minX + POOL_HEADER, height: maxY - minY + POOL_HEADER };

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
  return wrap(processId, collab, semantics, flows, collabId, shapes, edgesXml);
}

function wrap(
  processId: string,
  collabBlock: string,
  semantics: string,
  flows: string,
  planeEl: string,
  shapes: string,
  edgesXml: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${XMLNS} id="Definitions_1">
${collabBlock ? collabBlock + '\n' : ''}  <bpmn:process id="${processId}" isExecutable="false">
${semantics}
${flows}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${planeEl}">
${shapes}
${edgesXml}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}



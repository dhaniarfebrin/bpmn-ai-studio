import type { FullGraph } from './graphSchema';
import type { NodeType } from './graphSchema';
import { nodeBounds, sideAnchor, type Bounds, type Side } from './coordSystem';

const PAD = 50;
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

// Infer which side of the source a flow leaves from, based on target position.
function inferSide(src: { x: number; y: number }, tgt: { x: number; y: number }): Side {
  const dx = tgt.x - src.x;
  const dy = tgt.y - src.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

function flowsToEdges(graph: RenderGraph): Edge[] {
  const centerById = new Map<string, { x: number; y: number }>();
  for (const n of graph.nodes) centerById.set(n.id, n.center);

  return graph.flows.map(f => {
    const src = centerById.get(f.from);
    const tgt = centerById.get(f.to);
    const fromSide: Side = src && tgt ? inferSide(src, tgt) : 'right';
    return {
      id: f.id,
      sourceId: f.from,
      targetId: f.to,
      fromSide,
      toSide: OPP[fromSide],
      label: f.label,
    };
  });
}

function r(n: number) { return Math.round(n); }

function shapeEl(shapeId: string, bpmnEl: string, b: Bounds, attrs = '') {
  return `      <bpmndi:BPMNShape id="${shapeId}" bpmnElement="${bpmnEl}"${attrs}>\n        <dc:Bounds x="${r(b.x)}" y="${r(b.y)}" width="${r(b.width)}" height="${r(b.height)}" />\n      </bpmndi:BPMNShape>`;
}

function edgeEl(edge: Edge, sb: Bounds, tb: Bounds) {
  const wp1 = sideAnchor(sb, edge.fromSide);
  const wp2 = sideAnchor(tb, edge.toSide);
  const lbl = edge.label
    ? `\n        <bpmndi:BPMNLabel><dc:Bounds x="${r((wp1.x + wp2.x) / 2 - 30)}" y="${r((wp1.y + wp2.y) / 2 - 10)}" width="60" height="20" /></bpmndi:BPMNLabel>`
    : '';
  return `      <bpmndi:BPMNEdge id="Edge_${edge.id}" bpmnElement="${edge.id}">\n        <di:waypoint x="${r(wp1.x)}" y="${r(wp1.y)}" />\n        <di:waypoint x="${r(wp2.x)}" y="${r(wp2.y)}" />${lbl}\n      </bpmndi:BPMNEdge>`;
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
    if (prev && cur) {
      boundaries.push((prev.maxY + cur.minY) / 2);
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

// TEMP compat shim: converts legacy FullGraph → RenderGraph.
// Used by declarative pipeline in useChatLogic.ts until Phase 4 removes that path.
// Delete this + its import when the declarative pipeline is retired.
export function fullGraphToRenderGraph(fg: FullGraph): RenderGraph {
  const flows: RenderGraph['flows'] = [];
  let seq = 0;
  for (const n of fg.nodes) {
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const c = n.connections[side];
      if (c) flows.push({ id: `Flow_${++seq}`, from: n.id, to: c.toId, kind: c.kind, label: c.label });
    }
    for (const extra of n.extraEdges ?? []) {
      flows.push({ id: `Flow_${++seq}`, from: n.id, to: extra.toId, kind: extra.kind, label: extra.label });
    }
  }
  return {
    processName: fg.pools?.[0]?.name ?? 'Process',
    hasCollaboration: (fg.pools?.length ?? 0) > 0 || (fg.lanes?.length ?? 0) > 0,
    pools: (fg.pools ?? []).map(p => ({ id: p.id, name: p.name })),
    lanes: (fg.lanes ?? []).map(l => ({ id: l.id, name: l.name, order: l.order })),
    nodes: fg.nodes.map(n => ({
      id: n.id,
      type: n.type,
      name: n.name,
      laneId: n.laneId,
      center: n.center,
      scale: n.scale,
    })),
    flows,
  };
}

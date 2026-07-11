import type { FullGraph, Node } from './graphSchema';
import { nodeBounds, sideAnchor, type Bounds, type Side } from './coordSystem';

const PAD = 50;
const POOL_HEADER = 30; // left vertical strip
const XMLNS = `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="http://bpmn.io/schema/bpmn"`;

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

function collectEdges(nodes: Node[]): Edge[] {
  const edges: Edge[] = [];
  let seq = 0;
  for (const node of nodes) {
    for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
      const conn = node.connections[side];
      if (conn) {
        edges.push({ id: `Flow_${++seq}`, sourceId: node.id, targetId: conn.toId, fromSide: side, toSide: OPP[side], label: conn.label });
      }
    }
    for (const extra of node.extraEdges ?? []) {
      edges.push({ id: `Flow_${++seq}`, sourceId: node.id, targetId: extra.toId, fromSide: 'right', toSide: 'left', label: extra.label });
    }
  }
  return edges;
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

function nodeSemanticXml(n: Node): string {
  const tag = typeToXmlTag(n.type);
  return `    <${tag} id="${n.id}"${n.name ? ` name="${esc(n.name)}"` : ''} />`;
}

function flowSemanticXml(e: Edge, label?: string): string {
  return `    <bpmn:sequenceFlow id="${e.id}" sourceRef="${e.sourceId}" targetRef="${e.targetId}"${label ? ` name="${esc(label)}"` : ''} />`;
}

export function graphToXml(graph: FullGraph): string {
  const edges = collectEdges(graph.nodes);
  const bmap = new Map<string, Bounds>();
  for (const n of graph.nodes) bmap.set(n.id, nodeBounds(n.type, n.center, n.scale));

  const hasLanes = (graph.lanes?.length ?? 0) > 0;

  if (!hasLanes) return buildSimple(graph, edges, bmap);
  return buildWithLanes(graph, edges, bmap);
}

function buildSimple(graph: FullGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const processId = 'Process_1';
  const semantics = graph.nodes.map(nodeSemanticXml).join('\n');
  const flows = edges.map(e => flowSemanticXml(e, e.label)).join('\n');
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

function buildWithLanes(graph: FullGraph, edges: Edge[], bmap: Map<string, Bounds>): string {
  const processId = 'Process_1';
  const collabId = 'Collaboration_1';
  const participantId = 'Participant_1';
  const poolName = graph.pools?.[0]?.name ?? 'Process';

  const sortedLanes = [...(graph.lanes ?? [])].sort((a, b) => a.order - b.order);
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
  const flows = edges.map(e => flowSemanticXml(e, e.label)).join('\n');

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

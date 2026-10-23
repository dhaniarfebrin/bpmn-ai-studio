import { graphToXml, type RenderGraph } from './graphToXml';
import { richGraphToRenderGraph } from './richGraphToRender';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`graphToXml selfcheck FAIL: ${msg}`);
}

function extractLaneBounds(xml: string): { id: string; y: number; height: number }[] {
  const re = /bpmnElement="(Lane_[^"]+)"[^>]*>[\s\S]*?<dc:Bounds[^/]*y="([^"]+)"[^/]*height="([^"]+)"/g;
  const results: { id: string; y: number; height: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    results.push({ id: m[1], y: Number(m[2]), height: Number(m[3]) });
  }
  return results.sort((a, b) => a.y - b.y);
}

const twoLaneGraph: RenderGraph = {
  processName: 'Process',
  hasCollaboration: true,
  pools: [],
  lanes: [
    { id: 'Lane_A', name: 'A', order: 0 },
    { id: 'Lane_B', name: 'B', order: 1 },
  ],
  nodes: [
    { id: 'Start_1', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_A', center: { x: 2, y: 2 }, scale: 1 },
    { id: 'Task_1', type: 'bpmn:Task', name: 'Task', laneId: 'Lane_B', center: { x: 2, y: 6 }, scale: 1 },
  ],
  flows: [],
};

const threeLaneGraph: RenderGraph = {
  processName: 'Process',
  hasCollaboration: true,
  pools: [],
  lanes: [
    { id: 'Lane_A', name: 'A', order: 0 },
    { id: 'Lane_B', name: 'B', order: 1 },
    { id: 'Lane_C', name: 'C', order: 2 },
  ],
  nodes: [
    { id: 'Start_1', type: 'bpmn:StartEvent', name: 'S', laneId: 'Lane_A', center: { x: 2, y: 2 }, scale: 1 },
    { id: 'Task_1', type: 'bpmn:Task', name: 'T', laneId: 'Lane_B', center: { x: 2, y: 6 }, scale: 1 },
    { id: 'End_1', type: 'bpmn:EndEvent', name: 'E', laneId: 'Lane_C', center: { x: 2, y: 10 }, scale: 1 },
  ],
  flows: [],
};

// Check 1: 2-lane graph — lanes touch (no gap)
const xml2 = graphToXml(twoLaneGraph);
const lanes2 = extractLaneBounds(xml2);
assert(lanes2.length === 2, `expected 2 lane shapes, got ${lanes2.length}`);
const [l2a, l2b] = lanes2;
assert(
  Math.abs((l2a.y + l2a.height) - l2b.y) < 2,
  `2-lane gap: lane[0] bottom=${l2a.y + l2a.height} lane[1] top=${l2b.y}`,
);

// Check 2: 3-lane graph — all adjacent pairs touch
const xml3 = graphToXml(threeLaneGraph);
const lanes3 = extractLaneBounds(xml3);
assert(lanes3.length === 3, `expected 3 lane shapes, got ${lanes3.length}`);
for (let i = 0; i < lanes3.length - 1; i++) {
  const bottom = lanes3[i].y + lanes3[i].height;
  const top = lanes3[i + 1].y;
  assert(Math.abs(bottom - top) < 2, `3-lane gap at pair [${i},${i+1}]: bottom=${bottom} top=${top}`);
}

// Check 3: model layout values do not change the XML
const now = '2026-07-11T00:00:00Z';
const richWith = (x: number, y: number, scale: number): RichGraphType => RichGraph.parse({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p' },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', layout: { center: { x, y }, scale } },
    { id: 'A', type: 'bpmn:Task', name: 'A', layout: { center: { x: x + 7, y: y + 5 }, scale } },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E', layout: { center: { x: x + 13, y: y + 9 }, scale } },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'A' },
    { id: 'F2', from: 'A', to: 'E' },
  ],
});
const xmlLayoutA = graphToXml(richGraphToRenderGraph(richWith(2, 2, 1)));
const xmlLayoutB = graphToXml(richGraphToRenderGraph(richWith(80, 60, 2)));
assert(xmlLayoutA === xmlLayoutB, '3: layout values changed the XML');

// Check 4: parallel flows out of one gateway get distinct vertical-segment x
const gatewayGraph: RenderGraph = {
  processName: 'Process',
  hasCollaboration: false,
  pools: [],
  lanes: [],
  nodes: [
    { id: 'Gw', type: 'bpmn:ExclusiveGateway', name: 'Gw', center: { x: 2, y: 2 }, scale: 1 },
    { id: 'T1', type: 'bpmn:Task', name: 'T1', center: { x: 2, y: 7 }, scale: 1 },
    { id: 'T2', type: 'bpmn:Task', name: 'T2', center: { x: 2, y: 11 }, scale: 1 },
  ],
  flows: [
    { id: 'F1', from: 'Gw', to: 'T1', kind: 'sequence' },
    { id: 'F2', from: 'Gw', to: 'T2', kind: 'sequence' },
  ],
};
const gatewayXml = graphToXml(gatewayGraph);
function verticalXs(edgeId: string): number[] {
  const block = gatewayXml.split(`bpmnElement="${edgeId}">`)[1]?.split('</bpmndi:BPMNEdge>')[0] ?? '';
  const pts = [...block.matchAll(/<di:waypoint x="(-?\d+)" y="(-?\d+)" \/>/g)];
  return [Number(pts[1]?.[1]), Number(pts[2]?.[1])];
}
const xs1 = verticalXs('F1');
const xs2 = verticalXs('F2');
assert(xs1.length === 2 && xs2.length === 2, '4: missing waypoints');
assert(xs1[0] !== xs2[0], `4: parallel vertical segments share x ${xs1[0]}`);

console.log('graphToXml selfcheck PASS');

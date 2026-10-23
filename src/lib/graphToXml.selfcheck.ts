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

// Check 5: two pools — one collaboration, per-pool processes/lane sets, message flow, gateway default
const twoPoolGraph: RenderGraph = {
  processName: 'Collab',
  hasCollaboration: true,
  pools: [
    { id: 'Pool_A', name: 'Alpha' },
    { id: 'Pool_B', name: 'Beta' },
  ],
  lanes: [
    { id: 'Lane_A1', name: 'Alpha 1', order: 0, poolId: 'Pool_A' },
    { id: 'Lane_A2', name: 'Alpha 2', order: 1, poolId: 'Pool_A' },
    { id: 'Lane_B1', name: 'Beta 1', order: 0, poolId: 'Pool_B' },
  ],
  nodes: [
    { id: 'Start_A', type: 'bpmn:StartEvent', name: 'SA', laneId: 'Lane_A1', center: { x: 40, y: 40 }, scale: 1 },
    { id: 'Gw', type: 'bpmn:ExclusiveGateway', name: 'G', laneId: 'Lane_A1', center: { x: 120, y: 40 }, scale: 1 },
    { id: 'T_A', type: 'bpmn:Task', name: 'TA', laneId: 'Lane_A2', center: { x: 200, y: 120 }, scale: 1 },
    { id: 'T_B', type: 'bpmn:Task', name: 'TB', laneId: 'Lane_A2', center: { x: 200, y: 200 }, scale: 1 },
    { id: 'Start_B', type: 'bpmn:StartEvent', name: 'SB', laneId: 'Lane_B1', center: { x: 40, y: 420 }, scale: 1 },
    { id: 'T_B2', type: 'bpmn:Task', name: 'TB2', laneId: 'Lane_B1', center: { x: 160, y: 420 }, scale: 1 },
  ],
  flows: [
    { id: 'F1', from: 'Start_A', to: 'Gw', kind: 'sequence' },
    { id: 'f_x', from: 'Gw', to: 'T_A', kind: 'sequence', default: true },
    { id: 'F3', from: 'Gw', to: 'T_B', kind: 'sequence' },
    { id: 'F4', from: 'Start_B', to: 'T_B2', kind: 'sequence' },
    { id: 'f_m1', from: 'T_A', to: 'Start_B', kind: 'message', label: 'msg' },
  ],
};

function countMatches(xml: string, re: RegExp): number {
  return [...xml.matchAll(re)].length;
}

function laneSetRefs(xml: string, laneSetId: string): string[] {
  const block = xml.split(`<bpmn:laneSet id="${laneSetId}">`)[1]?.split('</bpmn:laneSet>')[0] ?? '';
  return [...block.matchAll(/<bpmn:flowNodeRef>([^<]+)<\/bpmn:flowNodeRef>/g)].map(m => m[1]);
}

const poolXml = graphToXml(twoPoolGraph);
assert(countMatches(poolXml, /<bpmn:participant /g) === 2, `5: participants=${countMatches(poolXml, /<bpmn:participant /g)}`);
assert(countMatches(poolXml, /<bpmn:process /g) === 2, `5: processes=${countMatches(poolXml, /<bpmn:process /g)}`);
assert(countMatches(poolXml, /<bpmn:messageFlow /g) === 1, `5: messageFlows=${countMatches(poolXml, /<bpmn:messageFlow /g)}`);
assert(countMatches(poolXml, /<bpmn:collaboration /g) === 1, '5: expected one collaboration');
assert(poolXml.includes('bpmnElement="Collaboration_1"'), '5: plane does not point at collaboration');

const refs1 = laneSetRefs(poolXml, 'LaneSet_1');
const refs2 = laneSetRefs(poolXml, 'LaneSet_2');
assert(
  ['Start_A', 'Gw', 'T_A', 'T_B'].every(id => refs1.includes(id)),
  `5: LaneSet_1 refs=[${refs1}]`,
);
assert(['Start_B', 'T_B2'].every(id => refs2.includes(id)), `5: LaneSet_2 refs=[${refs2}]`);
assert(!refs1.includes('Start_B') && !refs2.includes('Start_A'), '5: lane refs leaked across pools');

const poolOf: Record<string, number> = { Start_A: 1, Gw: 1, T_A: 1, T_B: 1, Start_B: 2, T_B2: 2 };
const seqPairs = [...poolXml.matchAll(/<bpmn:sequenceFlow id="[^"]+" sourceRef="([^"]+)" targetRef="([^"]+)"/g)];
assert(seqPairs.length === 4, `5: sequenceFlows=${seqPairs.length}`);
assert(seqPairs.every(([, s, t]) => poolOf[s] === poolOf[t]), '5: sequenceFlow crosses pools');

const poolLaneBounds = extractLaneBounds(poolXml);
assert(poolLaneBounds.length === 3, `5: lane shapes=${poolLaneBounds.length}`);
assert(poolLaneBounds.every(l => l.height >= 0), `5: negative lane height in [${poolLaneBounds.map(l => l.height)}]`);
assert(/<bpmn:exclusiveGateway[^>]* default="f_x"/.test(poolXml), '5: gateway default flow missing');

// Check 6: single pool keeps one participant and emits no message flows
const singlePoolGraph: RenderGraph = {
  processName: 'Solo Process',
  hasCollaboration: true,
  pools: [{ id: 'Pool_S', name: 'Solo' }],
  lanes: [{ id: 'Lane_S', name: 'Only', order: 0, poolId: 'Pool_S' }],
  nodes: [
    { id: 'S_S', type: 'bpmn:StartEvent', name: 'S', laneId: 'Lane_S', center: { x: 40, y: 40 }, scale: 1 },
    { id: 'T_S', type: 'bpmn:Task', name: 'T', laneId: 'Lane_S', center: { x: 140, y: 40 }, scale: 1 },
  ],
  flows: [{ id: 'F_S', from: 'S_S', to: 'T_S', kind: 'sequence' }],
};
const singleXml = graphToXml(singlePoolGraph);
assert(countMatches(singleXml, /<bpmn:participant /g) === 1, '6: expected exactly one participant');
assert(singleXml.includes('name="Solo"'), '6: participant name not from pools[0]');
assert(countMatches(singleXml, /<bpmn:messageFlow /g) === 0, '6: unexpected messageFlow');

// Check 7: condition text is escaped; several flagged defaults resolve to the smallest flow id
const condXml = graphToXml({
  ...gatewayGraph,
  flows: [
    { id: 'F1', from: 'Gw', to: 'T1', kind: 'sequence', default: true, condition: 'a & b' },
    { id: 'F2', from: 'Gw', to: 'T2', kind: 'sequence', default: true },
  ],
});
assert(condXml.includes('default="F1"'), '7: gateway default not the smallest flagged flow id');
assert(
  condXml.includes('<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">a &amp; b</bpmn:conditionExpression>'),
  '7: condition expression missing or unescaped',
);

console.log('graphToXml selfcheck PASS');

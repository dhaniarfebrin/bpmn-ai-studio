import { graphToXml, type RenderGraph } from './graphToXml';
import { nodeBounds } from './coordSystem';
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

// Check 1b: lane-less flow node is rejected, never emitted without a lane ref.
let laneError = '';
try {
  graphToXml({
    ...twoLaneGraph,
    nodes: [
      ...twoLaneGraph.nodes,
      { id: 'Task_Orphan', type: 'bpmn:Task', name: 'Orphan', center: { x: 2, y: 10 }, scale: 1 },
    ],
  });
} catch (error) {
  laneError = error instanceof Error ? error.message : String(error);
}
assert(laneError.includes('Task_Orphan') && laneError.includes('no lane membership'), `1b: ${laneError}`);

// Check 2: 3-lane graph — all adjacent pairs touch
const xml3 = graphToXml(threeLaneGraph);
const lanes3 = extractLaneBounds(xml3);
assert(lanes3.length === 3, `expected 3 lane shapes, got ${lanes3.length}`);
for (let i = 0; i < lanes3.length - 1; i++) {
  const bottom = lanes3[i].y + lanes3[i].height;
  const top = lanes3[i + 1].y;
  assert(Math.abs(bottom - top) < 2, `3-lane gap at pair [${i},${i+1}]: bottom=${bottom} top=${top}`);
}

// Check 2b: nested lanes emit childLaneSet and a parent shape that contains its children.
const nestedLaneGraph: RenderGraph = {
  processName: 'Nested',
  hasCollaboration: true,
  pools: [{ id: 'Pool_N', name: 'Nested' }],
  lanes: [
    { id: 'outer', name: 'Outer', order: 0, poolId: 'Pool_N' },
    { id: 'inner_a', name: 'Inner A', order: 0, poolId: 'Pool_N', parentLaneId: 'outer' },
    { id: 'inner_b', name: 'Inner B', order: 1, poolId: 'Pool_N', parentLaneId: 'outer' },
  ],
  nodes: [
    { id: 'S_N', type: 'bpmn:StartEvent', name: 'S', laneId: 'outer', center: { x: 4, y: 2 }, scale: 1 },
    { id: 'T_NA', type: 'bpmn:Task', name: 'A', laneId: 'inner_a', center: { x: 8, y: 6 }, scale: 1 },
    { id: 'T_NB', type: 'bpmn:Task', name: 'B', laneId: 'inner_b', center: { x: 8, y: 10 }, scale: 1 },
  ],
  flows: [],
};
const nestedLaneXml = graphToXml(nestedLaneGraph);
assert(nestedLaneXml.includes('<bpmn:childLaneSet id="LaneSet_outer">'), '2b: childLaneSet missing');
const boundsFor = (id: string): { y: number; height: number } | undefined => {
  const match = new RegExp(
    `<bpmndi:BPMNShape[^>]*bpmnElement="${id}"[^>]*>[\\s\\S]*?<dc:Bounds[^>]*y="([^"]+)"[^>]*height="([^"]+)"`,
  ).exec(nestedLaneXml);
  return match ? { y: Number(match[1]), height: Number(match[2]) } : undefined;
};
const outerLane = boundsFor('outer');
const innerA = boundsFor('inner_a');
const innerB = boundsFor('inner_b');
assert(outerLane && innerA && innerB, '2b: nested lane shapes missing');
if (outerLane && innerA && innerB) {
  for (const inner of [innerA, innerB]) {
    assert(
      inner.y >= outerLane.y && inner.y + inner.height <= outerLane.y + outerLane.height,
      `2b: inner lane outside outer lane`,
    );
  }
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

// Check 4: every edge carries 2+ waypoints ahead of its label; one BPMNEdge per flow; labels survive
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
    { id: 'F2', from: 'Gw', to: 'T2', kind: 'sequence', label: 'yes' },
  ],
};
const gatewayXml = graphToXml(gatewayGraph);
for (const edge of gatewayXml.split('<bpmndi:BPMNEdge ').slice(1)) {
  const body = edge.slice(0, edge.indexOf('</bpmndi:BPMNEdge>'));
  assert(countMatches(body, /<di:waypoint /g) >= 2, '4: edge with fewer than 2 waypoints');
  const label = body.indexOf('<bpmndi:BPMNLabel>');
  assert(label === -1 || body.lastIndexOf('<di:waypoint ') < label, '4: waypoint after the label');
}
assert(countMatches(gatewayXml, /<bpmndi:BPMNEdge /g) === gatewayGraph.flows.length, '4: edge count mismatch');
assert(gatewayXml.includes('<bpmndi:BPMNLabel>'), '4: labelled flow lost its BPMNLabel');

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

// Check 8: new node kinds, event definitions, data objects, association flows
const extendedGraph: RenderGraph = {
  processName: 'P',
  hasCollaboration: false,
  pools: [],
  lanes: [],
  nodes: [
    { id: 'EG', type: 'bpmn:EventBasedGateway', name: 'EG', center: { x: 2, y: 2 }, scale: 1 },
    { id: 'IT', type: 'bpmn:IntermediateThrowEvent', name: 'IT', center: { x: 6, y: 2 }, scale: 1, eventDefinition: 'message' },
    { id: 'IC', type: 'bpmn:IntermediateCatchEvent', name: 'IC', center: { x: 10, y: 2 }, scale: 1, eventDefinition: 'timer' },
    { id: 'IC0', type: 'bpmn:IntermediateCatchEvent', name: 'IC0', center: { x: 14, y: 2 }, scale: 1 },
    { id: 'DOR', type: 'bpmn:DataObjectReference', name: 'Doc', center: { x: 2, y: 6 }, scale: 1 },
    { id: 'T', type: 'bpmn:Task', name: 'T', center: { x: 6, y: 6 }, scale: 1 },
  ],
  flows: [
    { id: 'F1', from: 'EG', to: 'IT', kind: 'sequence' },
    { id: 'A1', from: 'DOR', to: 'T', kind: 'association' },
  ],
};
const extXml = graphToXml(extendedGraph);
assert(extXml.includes('<bpmn:eventBasedGateway id="EG"'), '8: eventBasedGateway tag missing');
assert(
  /<bpmn:intermediateThrowEvent id="IT"[^>]*>(?:\s*<bpmn:(?:incoming|outgoing)>[^<]*<\/bpmn:(?:incoming|outgoing)>)*\s*<bpmn:messageEventDefinition[^>]*\/>/.test(extXml),
  '8: messageEventDefinition missing',
);
assert(
  /<bpmn:intermediateCatchEvent id="IC"[^>]*>\s*<bpmn:timerEventDefinition[^>]*\/>/.test(extXml),
  '8: timerEventDefinition missing',
);
assert(
  /<bpmn:intermediateCatchEvent id="IC0"[^>]*\/>/.test(extXml),
  '8: intermediate event without eventDefinition should stay empty',
);
assert(extXml.includes('dataObjectRef="DataObject_DOR"'), '8: dataObjectRef missing');
assert(countMatches(extXml, /dataObjectRef=/g) === 1, '8: expected exactly one dataObjectRef');
assert(countMatches(extXml, /<bpmn:dataObject /g) === 1, '8: expected exactly one dataObject');
assert(extXml.includes('<bpmn:dataObject id="DataObject_DOR" />'), '8: dataObject sibling missing');
assert(extXml.includes('<bpmn:association id="A1"'), '8: association tag missing');
assert(!extXml.includes('<bpmn:sequenceFlow id="A1"'), '8: association emitted as sequenceFlow');
assert(!/<bpmn:association[^>]* name=/.test(extXml), '8: association must not carry a name');
assert(countMatches(extXml, /<bpmndi:BPMNEdge id="Edge_A1"/g) === 1, '8: association DI edge missing or duplicated');
assert(extXml.includes('<bpmn:sequenceFlow id="F1"'), '8: sequence flow lost');

// Check 9: subprocess nesting, boundary event, child flow, expanded DI bounds
const subGraph: RenderGraph = {
  processName: 'Sub',
  hasCollaboration: false,
  pools: [],
  lanes: [],
  nodes: [
    { id: 'Sub', type: 'bpmn:SubProcess', name: 'Sub', center: { x: 10, y: 10 }, scale: 1 },
    { id: 'T1', type: 'bpmn:Task', name: 'T1', subprocessId: 'Sub', center: { x: 12, y: 10 }, scale: 1 },
    { id: 'T2', type: 'bpmn:Task', name: 'T2', subprocessId: 'Sub', center: { x: 14, y: 10 }, scale: 1 },
    { id: 'B1', type: 'bpmn:BoundaryEvent', name: 'Timer', attachedTo: 'T1', cancelActivity: false, eventDefinition: 'timer', center: { x: 0, y: 0 }, scale: 1 },
    { id: 'After', type: 'bpmn:Task', name: 'After', center: { x: 20, y: 10 }, scale: 1 },
  ],
  flows: [
    { id: 'F_in', from: 'T1', to: 'T2', kind: 'sequence' },
    { id: 'F_out', from: 'T2', to: 'After', kind: 'sequence' },
  ],
};

function shapeBounds(xml: string, elementId: string): { x: number; y: number; width: number; height: number } {
  const block = xml.split(`bpmnElement="${elementId}"`)[1]?.split('</bpmndi:BPMNShape>')[0] ?? '';
  const m = block.match(/<dc:Bounds x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)"/);
  if (!m) throw new Error(`graphToXml selfcheck FAIL: no shape bounds for ${elementId}`);
  return { x: Number(m[1]), y: Number(m[2]), width: Number(m[3]), height: Number(m[4]) };
}

const subXml = graphToXml(subGraph);
const subBlock = subXml.split('<bpmn:subProcess id="Sub"')[1]?.split('</bpmn:subProcess>')[0] ?? '';
const afterSub = subXml.split('</bpmn:subProcess>')[1] ?? '';
assert(subXml.includes('isExpanded="true"'), '9: subProcess lost isExpanded');
assert(
  subBlock.includes('<bpmn:task id="T1"') && subBlock.includes('<bpmn:task id="T2"'),
  '9: subprocess children not nested',
);
assert(countMatches(subXml, /<bpmn:task id="T1"/g) === 1, '9: child duplicated at process level');
assert(countMatches(subXml, /<bpmn:task id="T2"/g) === 1, '9: child duplicated at process level');
assert(subBlock.includes('<bpmn:sequenceFlow id="F_in"'), '9: child flow not nested');
assert(countMatches(subXml, /<bpmn:sequenceFlow id="F_in"/g) === 1, '9: child flow duplicated');
assert(afterSub.includes('<bpmn:sequenceFlow id="F_out"'), '9: crossing flow not at process level');
assert(
  /<bpmn:boundaryEvent id="B1"[^>]*attachedToRef="T1"[^>]*cancelActivity="false"/.test(subXml),
  '9: boundaryEvent attrs missing',
);
assert(
  /<bpmn:boundaryEvent id="B1"[^>]*>\s*<bpmn:timerEventDefinition[^>]*\/>/.test(subXml),
  '9: boundaryEvent event definition missing',
);
assert(
  /<bpmndi:BPMNShape id="Shape_B1" bpmnElement="B1"/.test(subXml) &&
    !/<bpmndi:BPMNShape id="Shape_B1"[^>]*attachedTo=/.test(subXml),
  '9: boundary DI shape must not carry attachedTo (moddle rejects it)',
);
assert(
  /<bpmndi:BPMNShape id="Shape_Sub" bpmnElement="Sub"[^>]*isExpanded="true"/.test(subXml),
  '9: isExpanded must live on the DI shape, not the semantic element',
);
const subBounds = shapeBounds(subXml, 'Sub');
const ownSub = nodeBounds('bpmn:SubProcess', { x: 10, y: 10 }, 1);
assert(
  subBounds.width > ownSub.width && subBounds.height > ownSub.height,
  `9: subprocess bounds ${subBounds.width}x${subBounds.height} not expanded past own ${ownSub.width}x${ownSub.height}`,
);

// Check 10: artifacts, groups and link events in a two-pool collaboration
const artifactPoolGraph: RenderGraph = {
  processName: 'Artifact Collab',
  hasCollaboration: true,
  pools: [
    { id: 'Pool_A', name: 'Alpha' },
    { id: 'Pool_B', name: 'Beta' },
  ],
  lanes: [
    { id: 'Lane_A1', name: 'Alpha 1', order: 0, poolId: 'Pool_A' },
    { id: 'Lane_B1', name: 'Beta 1', order: 0, poolId: 'Pool_B' },
  ],
  nodes: [
    { id: 'S_A', type: 'bpmn:StartEvent', name: 'SA', laneId: 'Lane_A1', center: { x: 40, y: 40 }, scale: 1 },
    { id: 'T_A', type: 'bpmn:Task', name: 'TA', laneId: 'Lane_A1', group: 'Manual', center: { x: 140, y: 40 }, scale: 1 },
    { id: 'AN', type: 'bpmn:TextAnnotation', name: 'Note', text: 'hello <world>', center: { x: 40, y: 140 }, scale: 1 },
    { id: 'DS', type: 'bpmn:DataStoreReference', name: 'Store', center: { x: 140, y: 140 }, scale: 1 },
    { id: 'GRP', type: 'bpmn:Group', name: 'Manual', center: { x: 240, y: 40 }, scale: 1 },
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', name: 'Throw', eventDefinition: 'link', linkName: 'L1', laneId: 'Lane_B1', center: { x: 40, y: 340 }, scale: 1 },
    { id: 'LC', type: 'bpmn:IntermediateCatchEvent', name: 'Catch', eventDefinition: 'link', linkName: 'L1', laneId: 'Lane_B1', center: { x: 140, y: 340 }, scale: 1 },
    { id: 'T_B', type: 'bpmn:Task', name: 'TB', laneId: 'Lane_B1', center: { x: 240, y: 340 }, scale: 1 },
  ],
  flows: [
    { id: 'F1', from: 'S_A', to: 'T_A', kind: 'sequence' },
    { id: 'AS1', from: 'T_A', to: 'AN', kind: 'association' },
    { id: 'AS2', from: 'T_A', to: 'DS', kind: 'association' },
    { id: 'F2', from: 'LC', to: 'T_B', kind: 'sequence' },
    { id: 'M1', from: 'T_A', to: 'T_B', kind: 'message' },
  ],
};
const artifactXml = graphToXml(artifactPoolGraph);
assert(/\n {2}<bpmn:dataStore id="DataStore_DS" name="Store" \/>/.test(artifactXml), '10: root dataStore missing');
assert(artifactXml.includes('<bpmn:dataStoreReference id="DS" name="Store" dataStoreRef="DataStore_DS" />'), '10: dataStoreReference missing');
assert(artifactXml.includes('<bpmn:textAnnotation id="AN">'), '10: textAnnotation missing');
assert(artifactXml.includes('<bpmn:text>hello &lt;world&gt;</bpmn:text>'), '10: annotation text missing or unescaped');
assert(artifactXml.includes('<bpmn:category id="Category_GRP"><bpmn:categoryValue id="CategoryValue_GRP" value="Manual" /></bpmn:category>'), '10: category/categoryValue missing');
assert(artifactXml.includes('<bpmn:group id="GRP" categoryValueRef="CategoryValue_GRP" />'), '10: group missing');
assert(countMatches(artifactXml, /<bpmn:categoryValueRef>CategoryValue_GRP<\/bpmn:categoryValueRef>/g) === 1, '10: member categoryValueRef missing or duplicated');
assert(artifactXml.includes('<bpmn:linkEventDefinition id="LinkDef_LT" name="L1" />'), '10: throw linkEventDefinition missing');
assert(artifactXml.includes('<bpmn:linkEventDefinition id="LinkDef_LC" name="L1" />'), '10: catch linkEventDefinition missing');
assert(artifactXml.includes('name="Alpha"') && artifactXml.includes('name="Beta"'), '10: participants missing');
assert(countMatches(artifactXml, /<bpmn:participant /g) === 2, '10: participant count');
assert(countMatches(artifactXml, /<bpmn:messageFlow /g) === 1, '10: messageFlow count');
assert(countMatches(artifactXml, /<bpmn:association id="AS/g) === 2, '10: associations missing');

// Check 11: single-pool root extras survive both buildSimple and buildWithLanes
const simpleArtifactGraph: RenderGraph = {
  processName: 'Solo Artifacts',
  hasCollaboration: false,
  pools: [],
  lanes: [],
  nodes: [
    { id: 'T', type: 'bpmn:Task', name: 'T', group: 'G', center: { x: 40, y: 40 }, scale: 1 },
    { id: 'DS', type: 'bpmn:DataStoreReference', name: 'Store', center: { x: 40, y: 120 }, scale: 1 },
    { id: 'GRP', type: 'bpmn:Group', name: 'G', center: { x: 140, y: 40 }, scale: 1 },
  ],
  flows: [{ id: 'AS1', from: 'T', to: 'DS', kind: 'association' }],
};
const simpleArtifactXml = graphToXml(simpleArtifactGraph);
assert(simpleArtifactXml.includes('<bpmn:dataStore id="DataStore_DS"'), '11: buildSimple lost dataStore');
assert(simpleArtifactXml.includes('<bpmn:categoryValue id="CategoryValue_GRP" value="G"'), '11: buildSimple lost category');
assert(simpleArtifactXml.includes('<bpmn:group id="GRP" categoryValueRef="CategoryValue_GRP" />'), '11: buildSimple lost group');
assert(simpleArtifactXml.includes('<bpmn:categoryValueRef>CategoryValue_GRP</bpmn:categoryValueRef>'), '11: buildSimple lost member ref');

const laneArtifactGraph: RenderGraph = {
  processName: 'Laned Artifacts',
  hasCollaboration: true,
  pools: [{ id: 'Pool_L', name: 'Laned' }],
  lanes: [{ id: 'Lane_L', name: 'Only', order: 0, poolId: 'Pool_L' }],
  nodes: [
    { id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'Lane_L', group: 'G', center: { x: 40, y: 40 }, scale: 1 },
    { id: 'AN', type: 'bpmn:TextAnnotation', name: 'N', text: 'note', center: { x: 40, y: 120 }, scale: 1 },
    { id: 'GRP', type: 'bpmn:Group', name: 'G', center: { x: 140, y: 40 }, scale: 1 },
  ],
  flows: [{ id: 'AS1', from: 'T', to: 'AN', kind: 'association' }],
};
const laneArtifactXml = graphToXml(laneArtifactGraph);
assert(laneArtifactXml.includes('<bpmn:textAnnotation id="AN">'), '11: buildWithLanes lost textAnnotation');
assert(laneArtifactXml.includes('<bpmn:category id="Category_GRP">'), '11: buildWithLanes lost category');
assert(laneArtifactXml.includes('<bpmn:group id="GRP" categoryValueRef="CategoryValue_GRP" />'), '11: buildWithLanes lost group');
assert(laneArtifactXml.includes('<bpmn:categoryValueRef>CategoryValue_GRP</bpmn:categoryValueRef>'), '11: buildWithLanes lost member ref');

// Check 12: task/event coverage, timer details and loop markers
const coverageGraph: RenderGraph = {
  processName: 'Coverage',
  hasCollaboration: false,
  pools: [],
  lanes: [],
  nodes: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', eventDefinition: 'signal', center: { x: 2, y: 2 }, scale: 1 },
    { id: 'M', type: 'bpmn:ManualTask', name: 'Manual', loop: { type: 'standard', condition: 'retry', testBefore: true, maximum: 3 }, center: { x: 6, y: 2 }, scale: 1 },
    { id: 'G', type: 'bpmn:InclusiveGateway', name: 'Any?', center: { x: 10, y: 2 }, scale: 1 },
    { id: 'CG', type: 'bpmn:ComplexGateway', name: 'Complex', center: { x: 10, y: 6 }, scale: 1 },
    { id: 'C', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' }, center: { x: 14, y: 2 }, scale: 1 },
    { id: 'K', type: 'bpmn:IntermediateCatchEvent', name: 'Condition', eventDefinition: 'conditional', condition: 'stock > 0', center: { x: 14, y: 6 }, scale: 1 },
    { id: 'B', type: 'bpmn:BoundaryEvent', name: 'Error', attachedTo: 'M', eventDefinition: 'error', center: { x: 6, y: 2 }, scale: 1 },
    { id: 'CA', type: 'bpmn:CallActivity', name: 'Call', calledElement: 'Other', loop: { type: 'standard' }, center: { x: 22, y: 2 }, scale: 1 },
    { id: 'CP', type: 'bpmn:Task', name: 'Compensate', isForCompensation: true, center: { x: 26, y: 2 }, scale: 1 },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E', eventDefinition: 'terminate', center: { x: 18, y: 2 }, scale: 1 },
  ],
  flows: [],
};
const coverageXml = graphToXml(coverageGraph);
assert(coverageXml.includes('<bpmn:signalEventDefinition id="signalDef_S" />'), '12: signal start missing');
assert(coverageXml.includes('<bpmn:manualTask id="M" name="Manual">'), '12: manual task missing');
assert(coverageXml.includes('<bpmn:standardLoopCharacteristics testBefore="true" loopMaximum="3">'), '12: standard loop missing');
assert(coverageXml.includes('<bpmn:loopCondition xsi:type="bpmn:tFormalExpression">retry</bpmn:loopCondition>'), '12: loop condition missing');
assert(coverageXml.includes('loopMaximum="3"'), '12: loop maximum missing');
assert(coverageXml.includes('<bpmn:inclusiveGateway id="G" name="Any?" />'), '12: inclusive gateway missing');
assert(coverageXml.includes('<bpmn:complexGateway id="CG" name="Complex" />'), '12: complex gateway missing');
assert(coverageXml.includes('<bpmn:timerEventDefinition id="TimerDef_C"><bpmn:timeDuration>PT1H</bpmn:timeDuration></bpmn:timerEventDefinition>'), '12: timer detail missing');
assert(coverageXml.includes('<bpmn:conditionalEventDefinition id="ConditionalDef_K"><bpmn:condition xsi:type="bpmn:tFormalExpression">stock &gt; 0</bpmn:condition></bpmn:conditionalEventDefinition>'), '12: conditional definition missing');
assert(coverageXml.includes('<bpmn:errorEventDefinition id="errorDef_B" />'), '12: error boundary missing');
assert(coverageXml.includes('<bpmn:terminateEventDefinition id="terminateDef_E" />'), '12: terminate end missing');
assert(coverageXml.includes('<bpmn:callActivity id="CA" name="Call" calledElement="Other">'), '12: call activity missing');
assert(coverageXml.includes('<bpmn:standardLoopCharacteristics />'), '12: call activity loop missing');
assert(coverageXml.includes('<bpmn:task id="CP" name="Compensate" isForCompensation="true" />'), '12: compensation handler missing');

console.log('graphToXml selfcheck PASS');

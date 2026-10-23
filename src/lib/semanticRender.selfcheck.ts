import { richGraphToRenderGraph } from './richGraphToRender';
import { graphToXml } from './graphToXml';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`semanticRender selfcheck FAIL: ${msg}`);
}

const now = '2026-07-11T00:00:00Z';

// 3-lane collaboration diagram
const rich: RichGraphType = RichGraph.parse({
  version: 1,
  description: 'Leave approval',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'Leave approval' },
  process: { id: 'Process_1', name: 'Leave Approval', kind: 'collaboration' },
  pools: [{ id: 'Pool_1', name: 'Company' }],
  lanes: [
    { id: 'Lane_Employee', name: 'Employee', order: 0, role: 'Employee', responsibilities: ['submit'] },
    { id: 'Lane_HR', name: 'HR', order: 1, role: 'HR' },
    { id: 'Lane_Manager', name: 'Manager', order: 2, role: 'Manager' },
  ],
  elements: [
    { id: 'Start_1', type: 'bpmn:StartEvent', name: 'Start', laneId: 'Lane_Employee', layout: { center: { x: 2, y: 2 } } },
    { id: 'Task_Submit', type: 'bpmn:UserTask', name: 'Submit', laneId: 'Lane_Employee', layout: { center: { x: 5, y: 2 } } },
    { id: 'Task_Verify', type: 'bpmn:UserTask', name: 'Verify', laneId: 'Lane_HR', layout: { center: { x: 8, y: 6 } } },
    { id: 'Task_Approve', type: 'bpmn:UserTask', name: 'Approve', laneId: 'Lane_Manager', layout: { center: { x: 11, y: 10 } } },
    { id: 'End_1', type: 'bpmn:EndEvent', name: 'End', laneId: 'Lane_Manager', layout: { center: { x: 14, y: 10 } } },
    { id: 'Task_NoLane', type: 'bpmn:UserTask', name: 'Unassigned' },
  ],
  flows: [
    { id: 'Flow_1', from: 'Start_1', to: 'Task_Submit' },
    { id: 'Flow_2', from: 'Task_Submit', to: 'Task_Verify' },
    { id: 'Flow_3', from: 'Task_Verify', to: 'Task_Approve' },
    { id: 'Flow_4', from: 'Task_Approve', to: 'End_1' },
  ],
});

const render = richGraphToRenderGraph(rich);
const xml = graphToXml(render);

// XML sanity
assert(xml.startsWith('<?xml'), 'xml starts with prolog');
assert(xml.includes('<bpmn:definitions'), 'has definitions');

// Collaboration when kind=collaboration
assert(xml.includes('<bpmn:collaboration'), 'collaboration block present');
assert(xml.includes('<bpmn:participant'), 'participant present');

// All element ids present as semantic
for (const el of rich.elements) {
  assert(xml.includes(`id="${el.id}"`), `element id ${el.id} missing`);
}

// All flow ids present
for (const f of rich.flows) {
  assert(xml.includes(`id="${f.id}"`), `flow id ${f.id} missing`);
}

// All lane ids present + flowNodeRef entries
for (const lane of rich.lanes ?? []) {
  assert(xml.includes(`id="${lane.id}"`), `lane id ${lane.id} missing`);
}
assert(xml.includes('<bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>'), 'flowNodeRef for Start_1');
assert(xml.includes('<bpmn:flowNodeRef>Task_Verify</bpmn:flowNodeRef>'), 'flowNodeRef for Task_Verify');
// Element without laneId must land in some lane's flowNodeRef.
assert(
  [...xml.matchAll(/<bpmn:lane id="([^"]+)"[^>]*>([\s\S]*?)<\/bpmn:lane>/g)]
    .some(m => m[2].includes('<bpmn:flowNodeRef>Task_NoLane</bpmn:flowNodeRef>')),
  'flowNodeRef missing for lane-less element Task_NoLane',
);

// Lane bands are stacked, no gaps (spot check y ordering)
const laneShapes = [...xml.matchAll(/bpmnElement="(Lane_[^"]+)"[^>]*>[\s\S]*?<dc:Bounds[^/]*y="([^"]+)"[^/]*height="([^"]+)"/g)]
  .map(m => ({ id: m[1], y: Number(m[2]), height: Number(m[3]) }))
  .sort((a, b) => a.y - b.y);
assert(laneShapes.length === 3, `3 lane shapes, got ${laneShapes.length}`);
for (let i = 0; i < laneShapes.length - 1; i++) {
  const gap = laneShapes[i + 1].y - (laneShapes[i].y + laneShapes[i].height);
  assert(Math.abs(gap) < 2, `lane gap ${i}->${i+1}: ${gap}`);
}

console.log('semanticRender selfcheck PASS');

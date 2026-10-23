import assert from 'node:assert/strict';
import type { RichGraph } from './richGraphSchema';
import { normalizeRichGraph } from './richGraphNormalize';

const stamp = '2024-01-01T00:00:00.000Z';

function graph(over: Partial<RichGraph> = {}): RichGraph {
  return {
    version: 1,
    description: 'd',
    meta: { createdAt: stamp, updatedAt: stamp, originalPrompt: 'p', editHistory: [] },
    process: { id: 'Process_1', name: 'P', kind: 'process' },
    elements: [],
    flows: [],
    ...over,
  };
}

// Rule 1: lane renumber, tie-break by id, dense order.
const laneGraph = graph({
  lanes: [
    { id: 'L3', name: 'c', order: 0 },
    { id: 'L2', name: 'b', order: 0 },
    { id: 'L1', name: 'a', order: 0 },
  ],
  elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'S', laneId: 'L1' }],
});
const laneResult = normalizeRichGraph(laneGraph);
assert.deepEqual(laneResult.graph.lanes?.map((lane) => lane.id), ['L1', 'L2', 'L3']);
assert.deepEqual(laneResult.graph.lanes?.map((lane) => lane.order), [0, 1, 2]);
assert.deepEqual(
  laneResult.warnings.map((warning) => warning.code),
  ['lane-order', 'lane-order'],
);
console.log('PASS lane-order');

// Rule 2: orphan laneId remapped to lowest-order lane; removed when no lanes exist.
const orphanGraph = graph({
  lanes: [
    { id: 'L1', name: 'a', order: 0 },
    { id: 'L2', name: 'b', order: 1 },
  ],
  elements: [{ id: 'S', type: 'bpmn:Task', name: 'S', laneId: 'GONE' }],
});
const orphanResult = normalizeRichGraph(orphanGraph);
assert.equal(orphanResult.graph.elements[0].laneId, 'L1');
assert.deepEqual(orphanResult.warnings.map((warning) => warning.code), ['orphan-lane']);

const noLaneGraph = graph({
  elements: [{ id: 'S', type: 'bpmn:Task', name: 'S', laneId: 'GONE' }],
});
const noLaneResult = normalizeRichGraph(noLaneGraph);
assert.equal(noLaneResult.graph.elements[0].laneId, undefined);
assert.deepEqual(noLaneResult.warnings.map((warning) => warning.code), ['orphan-lane']);
console.log('PASS orphan-lane');

// Rule 3: missing laneId assigned to lowest-order lane.
const missingGraph = graph({
  lanes: [
    { id: 'L2', name: 'b', order: 1 },
    { id: 'L1', name: 'a', order: 0 },
  ],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A' },
    { id: 'B', type: 'bpmn:Task', name: 'B' },
  ],
});
const missingResult = normalizeRichGraph(missingGraph);
assert.deepEqual(missingResult.graph.elements.map((element) => element.laneId), ['L1', 'L1']);
// lane renumber also fires because L2 precedes L1 by array order but not by id/order
assert.ok(missingResult.warnings.some((warning) => warning.code === 'missing-lane'));
console.log('PASS missing-lane');

// Rule 4: dangling flows dropped, order kept, self-loops kept.
const flowGraph = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'T', type: 'bpmn:Task', name: 'T' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'S', to: 'NOPE' },
    { id: 'F3', from: 'T', to: 'T' },
  ],
});
const flowResult = normalizeRichGraph(flowGraph);
assert.deepEqual(flowResult.graph.flows.map((flow) => flow.id), ['F1', 'F3']);
assert.equal(flowResult.graph.flows[1].from, 'T');
assert.deepEqual(flowResult.warnings.map((warning) => warning.code), ['dangling-flow']);
console.log('PASS dangling-flow');

// Rule 5: duplicate ids across elements, flows, lanes, pools; bump skips taken ids.
const dupGraph = graph({
  pools: [{ id: 'P', name: 'pool' }],
  lanes: [{ id: 'L', name: 'lane', order: 0 }],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'a', laneId: 'L' },
    { id: 'A', type: 'bpmn:Task', name: 'b', laneId: 'L' },
    { id: 'A_2', type: 'bpmn:Task', name: 'c', laneId: 'L' },
  ],
  flows: [
    { id: 'F', from: 'A', to: 'A_2' },
    { id: 'F', from: 'A_2', to: 'A' },
  ],
});
const dupBefore = JSON.stringify(dupGraph);
const dupResult = normalizeRichGraph(dupGraph);
assert.deepEqual(dupResult.graph.elements.map((element) => element.id), ['A', 'A_3', 'A_2']);
assert.deepEqual(dupResult.graph.flows.map((flow) => flow.id), ['F', 'F_2']);
assert.equal(dupResult.graph.flows[0].from, 'A', 'first occurrence keeps id');
assert.equal(dupResult.graph.flows[1].to, 'A');
assert.deepEqual(
  dupResult.warnings.filter((warning) => warning.code === 'duplicate-id').length,
  2,
);
assert.equal(JSON.stringify(dupGraph), dupBefore, 'input not mutated');
console.log('PASS duplicate-id');

// Rule 6: pools imply collaboration.
const poolGraph = graph({ pools: [{ id: 'Pool_1', name: 'Company' }] });
const poolResult = normalizeRichGraph(poolGraph);
assert.equal(poolResult.graph.process.kind, 'collaboration');
assert.deepEqual(poolResult.warnings.map((warning) => warning.code), ['kind-fix']);

const noPoolGraph = graph({ elements: [{ id: 'S', type: 'bpmn:Task', name: 'S' }] });
assert.equal(normalizeRichGraph(noPoolGraph).graph.process.kind, 'process');
console.log('PASS kind-fix');

// Clean case: no warnings, deep-equal output, input untouched.
const clean = graph({
  lanes: [
    { id: 'L1', name: 'a', order: 0 },
    { id: 'L2', name: 'b', order: 1 },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', laneId: 'L1' },
    { id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'L2' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'T' },
  ],
});
const cleanBefore = JSON.stringify(clean);
const cleanResult = normalizeRichGraph(clean);
assert.deepEqual(cleanResult.warnings, []);
assert.deepEqual(cleanResult.graph, clean);
assert.notEqual(cleanResult.graph, clean, 'result is a fresh object');
assert.equal(JSON.stringify(clean), cleanBefore, 'input not mutated');
console.log('PASS clean-case');

console.log('richGraphNormalize selfcheck PASS');

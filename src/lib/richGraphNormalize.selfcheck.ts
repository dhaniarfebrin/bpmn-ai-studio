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

// Rule 1b: nested lanes keep parent-first order and dense sibling order.
const nestedLaneGraph = graph({
  lanes: [
    { id: 'outer', name: 'Outer', order: 0 },
    { id: 'inner_b', name: 'Inner B', order: 1, parentLaneId: 'outer' },
    { id: 'inner_a', name: 'Inner A', order: 0, parentLaneId: 'outer' },
  ],
  elements: [{ id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'inner_a' }],
});
const nestedLaneResult = normalizeRichGraph(nestedLaneGraph);
assert.deepEqual(nestedLaneResult.graph.lanes?.map((lane) => lane.id), ['outer', 'inner_a', 'inner_b']);
assert.deepEqual(nestedLaneResult.graph.lanes?.map((lane) => lane.parentLaneId), [undefined, 'outer', 'outer']);
assert.deepEqual(nestedLaneResult.graph.lanes?.map((lane) => lane.order), [0, 0, 1]);

const badParentGraph = graph({
  lanes: [
    { id: 'L1', name: 'One', order: 0 },
    { id: 'L2', name: 'Two', order: 0, parentLaneId: 'GONE' },
  ],
  elements: [{ id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'L2' }],
});
const badParentResult = normalizeRichGraph(badParentGraph);
assert.equal(badParentResult.graph.lanes?.find((lane) => lane.id === 'L2')?.parentLaneId, undefined);
assert.ok(badParentResult.warnings.some((warning) => warning.code === 'lane-parent'));
console.log('PASS nested-lane-order');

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

// Rule 7: missing poolId on a lane falls back to the first pool.
const missingPoolGraph = graph({
  pools: [
    { id: 'PA', name: 'A' },
    { id: 'PB', name: 'B' },
  ],
  lanes: [
    { id: 'L1', name: 'front office', order: 0 },
    { id: 'L2', name: 'b', order: 1, poolId: 'PA' },
  ],
});
const missingPoolResult = normalizeRichGraph(missingPoolGraph);
assert.deepEqual(missingPoolResult.graph.lanes?.map((lane) => lane.poolId), ['PA', 'PA']);
assert.deepEqual(
  missingPoolResult.warnings.map((warning) => warning.code),
  ['kind-fix', 'missing-pool', 'pool-emptied'],
);
console.log('PASS missing-pool');

// Rule 7: unknown poolId on a lane falls back to the first pool.
const orphanPoolGraph = graph({
  pools: [
    { id: 'PA', name: 'A' },
    { id: 'PB', name: 'B' },
  ],
  lanes: [{ id: 'L1', name: 'front office', order: 0, poolId: 'NOPE' }],
});
const orphanPoolResult = normalizeRichGraph(orphanPoolGraph);
assert.equal(orphanPoolResult.graph.lanes?.[0].poolId, 'PA');
assert.deepEqual(
  orphanPoolResult.warnings.map((warning) => warning.code),
  ['kind-fix', 'orphan-pool', 'pool-emptied'],
);
console.log('PASS orphan-pool');

// Rule 7: lanes reordered per pool, orders renumbered within each pool.
const perPoolGraph = graph({
  pools: [
    { id: 'PA', name: 'A' },
    { id: 'PB', name: 'B' },
  ],
  lanes: [
    { id: 'L1', name: 'a1', order: 0, poolId: 'PA' },
    { id: 'L2', name: 'b1', order: 1, poolId: 'PB' },
    { id: 'L3', name: 'a2', order: 2, poolId: 'PA' },
    { id: 'L4', name: 'b2', order: 3, poolId: 'PB' },
  ],
});
const perPoolResult = normalizeRichGraph(perPoolGraph);
assert.deepEqual(perPoolResult.graph.lanes?.map((lane) => lane.id), ['L1', 'L3', 'L2', 'L4']);
assert.deepEqual(perPoolResult.graph.lanes?.map((lane) => lane.order), [0, 1, 0, 1]);
assert.deepEqual(
  perPoolResult.graph.lanes?.map((lane) => lane.poolId),
  ['PA', 'PA', 'PB', 'PB'],
);
console.log('PASS per-pool-lane-order');

// Rule 7: sequence flow across pools becomes a message flow.
const crossPoolGraph = graph({
  pools: [
    { id: 'PA', name: 'A' },
    { id: 'PB', name: 'B' },
  ],
  lanes: [
    { id: 'L1', name: 'a', order: 0, poolId: 'PA' },
    { id: 'L2', name: 'b', order: 0, poolId: 'PB' },
  ],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A', laneId: 'L1' },
    { id: 'B', type: 'bpmn:Task', name: 'B', laneId: 'L2' },
  ],
  flows: [{ id: 'F1', from: 'A', to: 'B' }],
});
const crossPoolResult = normalizeRichGraph(crossPoolGraph);
assert.equal(crossPoolResult.graph.flows[0].kind, 'message');
assert.deepEqual(
  crossPoolResult.warnings.map((warning) => warning.code),
  ['kind-fix', 'sequence-cross-pool'],
);
console.log('PASS sequence-cross-pool');

// Rule 7: message flow inside one pool becomes a sequence flow; default passes through.
const samePoolGraph = graph({
  pools: [{ id: 'PA', name: 'A' }],
  lanes: [{ id: 'L1', name: 'a', order: 0, poolId: 'PA' }],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A', laneId: 'L1' },
    { id: 'B', type: 'bpmn:Task', name: 'B', laneId: 'L1' },
  ],
  flows: [{ id: 'F1', from: 'A', to: 'B', kind: 'message', default: true }],
});
const samePoolResult = normalizeRichGraph(samePoolGraph);
assert.equal(samePoolResult.graph.flows[0].kind, 'sequence');
assert.equal(samePoolResult.graph.flows[0].default, true);
assert.deepEqual(
  samePoolResult.warnings.map((warning) => warning.code),
  ['kind-fix', 'message-same-pool'],
);
console.log('PASS message-same-pool');

// Rule 7: a lane without poolId joins the pool of the same name, so message flows survive.
const byNameGraph = graph({
  pools: [
    { id: 'PA', name: 'Customer' },
    { id: 'PB', name: 'Shop' },
  ],
  lanes: [
    { id: 'L1', name: 'customer', order: 0 },
    { id: 'L2', name: 'Shop', order: 0 },
  ],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A', laneId: 'L1' },
    { id: 'B', type: 'bpmn:Task', name: 'B', laneId: 'L2' },
  ],
  flows: [{ id: 'F1', from: 'A', to: 'B', kind: 'message' }],
});
const byNameResult = normalizeRichGraph(byNameGraph);
assert.deepEqual(byNameResult.graph.lanes?.map((lane) => lane.poolId), ['PA', 'PB']);
assert.equal(byNameResult.graph.flows[0].kind, 'message');
assert.deepEqual(
  byNameResult.warnings.map((warning) => warning.code),
  ['kind-fix', 'pool-by-name', 'pool-by-name'],
);
console.log('PASS pool-by-name');

// Rule 7: unresolvable endpoints leave flow kinds untouched.
const noLanePoolGraph = graph({
  pools: [
    { id: 'PA', name: 'A' },
    { id: 'PB', name: 'B' },
  ],
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A' },
    { id: 'B', type: 'bpmn:Task', name: 'B' },
  ],
  flows: [
    { id: 'F1', from: 'A', to: 'B', kind: 'message' },
    { id: 'F2', from: 'B', to: 'A', kind: 'sequence' },
  ],
});
const noLanePoolResult = normalizeRichGraph(noLanePoolGraph);
assert.deepEqual(noLanePoolResult.graph.flows.map((flow) => flow.kind), ['message', 'sequence']);
assert.deepEqual(noLanePoolResult.warnings.map((warning) => warning.code), ['kind-fix']);
console.log('PASS unresolved-endpoints');

// Rule 8: unknown subprocess parents removed (missing, non-subprocess, self).
const unknownSubGraph = graph({
  elements: [
    { id: 'SP', type: 'bpmn:SubProcess', name: 'SP' },
    { id: 'T', type: 'bpmn:Task', name: 'T' },
    { id: 'B', type: 'bpmn:BoundaryEvent', name: 'B', attachedTo: 'T' },
    { id: 'A', type: 'bpmn:Task', name: 'A', subprocessId: 'GONE' },
    { id: 'C', type: 'bpmn:Task', name: 'C', subprocessId: 'T' },
    { id: 'D', type: 'bpmn:Task', name: 'D', subprocessId: 'D' },
    { id: 'E', type: 'bpmn:Task', name: 'E', subprocessId: 'SP' },
  ],
});
const unknownSubResult = normalizeRichGraph(unknownSubGraph);
assert.deepEqual(
  unknownSubResult.graph.elements.map((element) => element.subprocessId),
  [undefined, undefined, undefined, undefined, undefined, undefined, 'SP'],
);
assert.deepEqual(
  unknownSubResult.warnings.map((warning) => warning.code),
  ['subprocess-unknown', 'subprocess-unknown', 'subprocess-unknown'],
);
console.log('PASS subprocess-unknown');

// Rule 8: cyclic containment broken on every element in the cycle.
const cycleGraph = graph({
  elements: [
    { id: 'SP1', type: 'bpmn:SubProcess', name: 'SP1', subprocessId: 'SP2' },
    { id: 'SP2', type: 'bpmn:SubProcess', name: 'SP2', subprocessId: 'SP1' },
    { id: 'T', type: 'bpmn:Task', name: 'T', subprocessId: 'SP1' },
  ],
});
const cycleResult = normalizeRichGraph(cycleGraph);
assert.deepEqual(
  cycleResult.graph.elements.map((element) => element.subprocessId),
  [undefined, undefined, 'SP1'],
);
assert.deepEqual(
  cycleResult.warnings.map((warning) => warning.code),
  ['subprocess-cycle', 'subprocess-cycle'],
);
console.log('PASS subprocess-cycle');

// Rule 8: boundary event host must exist and must not itself be a boundary event.
const badHostGraph = graph({
  elements: [
    { id: 'T', type: 'bpmn:Task', name: 'T' },
    { id: 'B1', type: 'bpmn:BoundaryEvent', name: 'B1', attachedTo: 'NOPE' },
    { id: 'B2', type: 'bpmn:BoundaryEvent', name: 'B2', attachedTo: 'B1' },
  ],
});
const badHostResult = normalizeRichGraph(badHostGraph);
assert.deepEqual(
  badHostResult.graph.elements.map((element) => element.attachedTo),
  [undefined, undefined, undefined],
);
assert.deepEqual(
  badHostResult.warnings.map((warning) => warning.code),
  ['boundary-unknown-host', 'boundary-unknown-host'],
);
console.log('PASS boundary-unknown-host');

// Rule 8: boundary event inherits the host lane.
const boundaryLaneGraph = graph({
  lanes: [
    { id: 'L1', name: 'a', order: 0 },
    { id: 'L2', name: 'b', order: 1 },
  ],
  elements: [
    { id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'L1' },
    { id: 'B', type: 'bpmn:BoundaryEvent', name: 'B', laneId: 'L2', attachedTo: 'T' },
  ],
});
const boundaryLaneResult = normalizeRichGraph(boundaryLaneGraph);
assert.equal(boundaryLaneResult.graph.elements[1].laneId, 'L1');
assert.deepEqual(boundaryLaneResult.warnings.map((warning) => warning.code), ['boundary-lane']);
console.log('PASS boundary-lane');

// Rule 8: boundary event carries no subprocessId.
const boundarySubGraph = graph({
  elements: [
    { id: 'SP', type: 'bpmn:SubProcess', name: 'SP' },
    { id: 'B', type: 'bpmn:BoundaryEvent', name: 'B', attachedTo: 'SP', subprocessId: 'SP' },
  ],
});
const boundarySubResult = normalizeRichGraph(boundarySubGraph);
assert.equal(boundarySubResult.graph.elements[1].subprocessId, undefined);
assert.deepEqual(
  boundarySubResult.warnings.map((warning) => warning.code),
  ['boundary-in-subprocess'],
);
console.log('PASS boundary-in-subprocess');

// Clean case: no warnings, deep-equal output, input untouched.
const clean = graph({
  lanes: [
    { id: 'L1', name: 'a', order: 0 },
    { id: 'L2', name: 'b', order: 1 },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', laneId: 'L1' },
    { id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'L2' },
    { id: 'SP', type: 'bpmn:SubProcess', name: 'SP', laneId: 'L2' },
    { id: 'C', type: 'bpmn:Task', name: 'C', laneId: 'L2', subprocessId: 'SP' },
    {
      id: 'B',
      type: 'bpmn:BoundaryEvent',
      name: 'B',
      laneId: 'L2',
      attachedTo: 'SP',
      cancelActivity: false,
    },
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

// Rule 12: a flow crossing a subprocess boundary is dropped.
const crossScope = graph({
  elements: [
    { id: 'sub', type: 'bpmn:SubProcess', name: 'Sub' },
    { id: 'inner', type: 'bpmn:Task', name: 'Inner', subprocessId: 'sub' },
    { id: 'outer', type: 'bpmn:Task', name: 'Outer' },
  ],
  flows: [
    { id: 'keep', from: 'inner', to: 'inner', kind: 'sequence' },
    { id: 'drop', from: 'inner', to: 'outer', kind: 'sequence' },
  ],
});
const crossScopeResult = normalizeRichGraph(crossScope);
assert.deepEqual(crossScopeResult.graph.flows.map((flow) => flow.id), ['keep']);
assert.ok(crossScopeResult.warnings.some((warning) => warning.code === 'flow-cross-subprocess'));
console.log('PASS flow-cross-subprocess');

// Rule 2+3: artifacts get no lane; explicit laneId is kept as-is.
const artifactGraph = graph({
  lanes: [{ id: 'L1', name: 'One', order: 0 }],
  elements: [
    { id: 'T', type: 'bpmn:Task', name: 'T' },
    { id: 'A', type: 'bpmn:TextAnnotation', name: 'Note' },
    { id: 'D', type: 'bpmn:DataStoreReference', name: 'Store' },
    { id: 'G', type: 'bpmn:Group', name: 'Group' },
    { id: 'A2', type: 'bpmn:TextAnnotation', name: 'Kept', laneId: 'L1' },
  ],
});
const artifactResult = normalizeRichGraph(artifactGraph);
assert.deepEqual(
  artifactResult.graph.elements.map((element) => element.laneId),
  ['L1', undefined, undefined, undefined, 'L1'],
);
assert.deepEqual(
  artifactResult.warnings.map((warning) => warning.code),
  ['missing-lane'],
);
console.log('PASS lane-artifacts');

// Rule 8g: a group reference without a matching frame warns and is kept.
const missingGroup = graph({
  elements: [{ id: 'T', type: 'bpmn:Task', name: 'T', group: 'Manual Step' }],
});
const missingGroupResult = normalizeRichGraph(missingGroup);
assert.equal(missingGroupResult.graph.elements[0].group, 'Manual Step');
assert.ok(missingGroupResult.warnings.some((warning) => warning.code === 'group-missing'));
console.log('PASS group-missing');

// Rule 9: link events pair by name; orphan names and nameless links warn.
const linkGraph = graph({
  elements: [
    { id: 'th1', type: 'bpmn:IntermediateThrowEvent', name: 'T1', eventDefinition: 'link', linkName: 'ok' },
    { id: 'ca1', type: 'bpmn:IntermediateCatchEvent', name: 'C1', eventDefinition: 'link', linkName: 'ok' },
    { id: 'th2', type: 'bpmn:IntermediateThrowEvent', name: 'T2', eventDefinition: 'link', linkName: 'lonely' },
    { id: 'ca2', type: 'bpmn:IntermediateCatchEvent', name: 'C2', eventDefinition: 'link' },
  ],
});
const linkResult = normalizeRichGraph(linkGraph);
assert.deepEqual(linkResult.graph.elements.map((element) => element.id), ['th1', 'ca1', 'th2', 'ca2']);
assert.equal(linkResult.warnings.filter((warning) => warning.code === 'link-unpaired').length, 2);
assert.ok(linkResult.warnings.some((warning) => warning.code === 'link-unpaired' && warning.message.includes('lonely')));
console.log('PASS link-unpaired');

// Artifacts (data object included) need no lane: no missing-lane warning, laneId stays unset.
const dataObjectGraph = graph({
  lanes: [{ id: 'L1', name: 'One', order: 0 }],
  elements: [
    { id: 'T', type: 'bpmn:Task', name: 'T', laneId: 'L1' },
    { id: 'D', type: 'bpmn:DataObjectReference', name: 'Doc' },
  ],
});
const dataObjectResult = normalizeRichGraph(dataObjectGraph);
assert.equal(dataObjectResult.warnings.filter((warning) => warning.code === 'missing-lane').length, 0);
assert.equal(dataObjectResult.graph.elements.find((element) => element.id === 'D')?.laneId, undefined);
console.log('PASS artifact-lane');

console.log('richGraphNormalize selfcheck PASS');

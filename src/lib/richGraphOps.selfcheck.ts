import assert from 'node:assert/strict';
import { RichGraph, type RichGraph as RichGraphType } from './richGraphSchema';
import { applyGraphEditPlan, parseGraphEditPlan } from './richGraphOps';

const now = '2026-01-01T00:00:00.000Z';

function graph(): RichGraphType {
  return RichGraph.parse({
    version: 1,
    description: 'Base',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'T', type: 'bpmn:Task', name: 'Task' },
      { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'T', kind: 'sequence' },
      { id: 'F2', from: 'T', to: 'E', kind: 'sequence' },
    ],
  });
}

const renamed = applyGraphEditPlan(graph(), {
  description: 'Renamed task',
  ops: [{ kind: 'update-element', id: 'T', patch: { name: 'Renamed' } }],
});
assert.equal(renamed.elements.find((element) => element.id === 'T')?.name, 'Renamed');
assert.equal(renamed.description, 'Renamed task');

const created = applyGraphEditPlan(graph(), {
  description: 'Added task',
  ops: [
    {
      kind: 'create-element',
      element: { id: 'T2', type: 'bpmn:ServiceTask', name: 'Service' },
    },
    { kind: 'create-flow', flow: { id: 'F3', from: 'T', to: 'T2', kind: 'sequence' } },
    { kind: 'create-flow', flow: { id: 'F4', from: 'T2', to: 'E', kind: 'sequence' } },
  ],
});
assert(created.elements.some((element) => element.id === 'T2'), 'created element');
assert.equal(created.flows.filter((flow) => flow.from === 'T2' || flow.to === 'T2').length, 2);

const removed = applyGraphEditPlan(graph(), {
  ops: [
    { kind: 'remove-flow', id: 'F2' },
    { kind: 'remove-element', id: 'T' },
    { kind: 'create-flow', flow: { id: 'F3', from: 'S', to: 'E', kind: 'sequence' } },
    { kind: 'remove-flow', id: 'F1' },
  ],
});
assert(!removed.elements.some((element) => element.id === 'T'), 'removed element');
assert.equal(removed.flows[0].id, 'F3', 'replacement flow');

assert.equal(parseGraphEditPlan('{"needsFullGraph":true}').needsFullGraph, true);
assert.equal(parseGraphEditPlan('```json\n{"ops":[]}\n```').ops?.length, 0);

for (const plan of [
  { ops: [{ kind: 'create-flow', flow: { id: 'F3', from: 'S', to: 'missing', kind: 'sequence' } }] },
  { ops: [{ kind: 'create-element', element: { id: 'S', type: 'bpmn:Task', name: 'Duplicate' } }] },
  { ops: [{ kind: 'remove-element', id: 'missing' }] },
  { ops: [{ kind: 'update-element', id: 'T', patch: { eventDefinition: 'link' } }] },
  { needsFullGraph: true },
]) {
  let failed = false;
  try {
    applyGraphEditPlan(graph(), plan);
  } catch {
    failed = true;
  }
  assert.equal(failed, true, `plan should fail: ${JSON.stringify(plan)}`);
}

console.log('richGraphOps selfcheck PASS');

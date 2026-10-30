import assert from 'node:assert/strict';
import { RichGraph } from './richGraphSchema';
import { stripForEdit } from './richGraphStrip';

const now = '2026-01-01T00:00:00.000Z';

const types = [
  'bpmn:StartEvent',
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:ExclusiveGateway',
  'bpmn:Task',
  'bpmn:EndEvent',
] as const;

const elements = types.map((type, i) => ({
  id: `E${i}`,
  type,
  name: `Element ${i}`,
  label: `Label ${i}`,
  laneId: i % 2 === 0 ? 'L1' : 'L2',
  description: `A fairly long element description number ${i} used to inflate the payload`,
  attributes: {
    assignee: `user-${i}`,
    inputs: [`in-${i}`],
    outputs: [`out-${i}`],
    duration: `PT${i + 1}H`,
    custom: { colour: `#${i}${i}${i}${i}${i}${i}`, note: `custom note ${i}`, extra: { nested: i } },
  },
  layout: { center: { x: 100 + i * 50, y: 200 + i * 25 }, scale: 1 },
}));

const input = RichGraph.parse({
  version: 1,
  description: 'Top level description that must survive stripping untouched',
  meta: {
    createdAt: now,
    updatedAt: now,
    originalPrompt: 'Build me a process',
    editHistory: [
      { timestamp: now, prompt: 'p1', summary: 's1' },
      { timestamp: now, prompt: 'p2', summary: 's2' },
      { timestamp: now, prompt: 'p3', summary: 's3' },
    ],
  },
  process: { id: 'Process_1', name: 'Process', kind: 'collaboration', goal: 'Ship it' },
  pools: [{ id: 'Pool_1', name: 'Company', description: 'pool description kept' }],
  lanes: [
    { id: 'L1', name: 'HR', order: 0 },
    { id: 'L2', name: 'Management', order: 1, responsibilities: ['approve'] },
  ],
  elements,
  flows: [
    { id: 'F1', from: 'E0', to: 'E1', kind: 'sequence', label: 'next', description: 'flow description kept' },
    { id: 'F2', from: 'E1', to: 'E2' },
    { id: 'F3', from: 'E2', to: 'E3', kind: 'message' },
    { id: 'F4', from: 'E3', to: 'E4' },
    { id: 'F5', from: 'E4', to: 'E5' },
  ],
});

const before = JSON.stringify(input);
const stripped = stripForEdit(input);

// Result parses and is a fresh object.
assert.notEqual(stripped, input, 'returns a clone');
assert.equal(RichGraph.safeParse(stripped).success, true, 'stripped graph parses');

// meta reset.
assert.deepEqual(
  stripped.meta,
  { createdAt: '', updatedAt: '', originalPrompt: '', editHistory: [] },
  'meta reset',
);
assert.equal(stripped.meta.editHistory.length, 0, 'edit history emptied');

// No layout / attributes.custom anywhere on elements; the description (documentation) stays.
for (const element of stripped.elements) {
  assert.equal('layout' in element, false, `${element.id} has no layout`);
  assert.equal(element.description, input.elements.find((item) => item.id === element.id)?.description, `${element.id} keeps its description`);
  assert.equal('custom' in (element.attributes ?? {}), false, `${element.id} has no attributes.custom`);
  assert.equal(element.attributes?.assignee, `user-${element.id.slice(1)}`, 'other attributes kept');
  assert.equal(element.attributes?.duration, `PT${Number(element.id.slice(1)) + 1}H`, 'duration kept');
}
assert.equal(JSON.stringify(stripped).includes('"layout"'), false, 'no layout key in payload');
assert.equal(JSON.stringify(stripped).includes('"description"'), true, 'top-level/flow/pool descriptions kept');

// Everything else preserved.
assert.equal(stripped.version, 1);
assert.equal(stripped.description, input.description);
assert.equal(stripped.process.goal, 'Ship it');
assert.deepEqual(stripped.pools, input.pools);
assert.deepEqual(stripped.lanes, input.lanes);
assert.deepEqual(stripped.flows, input.flows);
assert.deepEqual(
  stripped.elements.map(({ id, type, name, label, laneId }) => ({ id, type, name, label, laneId })),
  input.elements.map(({ id, type, name, label, laneId }) => ({ id, type, name, label, laneId })),
  'element identity fields preserved',
);

// Input untouched.
assert.equal(JSON.stringify(input), before, 'input not mutated');

// Payload reduction >= 25% (layout, custom attributes and meta; descriptions are sent).
const beforeSize = before.length;
const afterSize = JSON.stringify(stripped).length;
assert.ok(
  afterSize <= beforeSize * 0.75,
  `payload should shrink >=25%: ${beforeSize} -> ${afterSize} (${(100 - (afterSize / beforeSize) * 100).toFixed(1)}%)`,
);

console.log('richGraphStrip selfcheck PASS');

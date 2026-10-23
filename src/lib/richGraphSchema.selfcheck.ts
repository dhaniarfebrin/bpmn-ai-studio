import assert from 'node:assert/strict';
import { RichGraph, EDIT_HISTORY_CAP } from './richGraphSchema';
import { capEditHistory, appendEditEntry } from './richGraphStorage';

const now = new Date().toISOString();

const minimal = RichGraph.parse({
  version: 1,
  description: 'Simple linear process',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'Process_1', name: 'X', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start' },
    { id: 'T', type: 'bpmn:Task', name: 'Do it' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assert.equal(minimal.elements.length, 3);
assert.equal(minimal.flows[0].kind, 'sequence', 'flow kind defaults to sequence');

const withLanes = RichGraph.parse({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'collaboration' },
  pools: [{ id: 'Pool_1', name: 'Company' }],
  lanes: [
    { id: 'L1', name: 'HR', order: 0 },
    { id: 'L2', name: 'Mgr', order: 1, responsibilities: ['approve'] },
  ],
  elements: [{ id: 'X', type: 'bpmn:UserTask', name: 'X', laneId: 'L1' }],
  flows: [],
});
assert.equal(withLanes.lanes?.length, 2);

const withDefaults = RichGraph.parse({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'T', type: 'bpmn:Task', name: 'T' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T', condition: 'ok', default: true },
    { id: 'F2', from: 'S', to: 'E' },
  ],
});
assert.equal(withDefaults.flows[0].default, true, 'default: true parses');
assert.equal(withDefaults.flows[1].default, undefined, 'missing default stays undefined');
assert.notEqual(withDefaults.flows[1].default, false, 'missing default is not false');

let badDefault = false;
try {
  RichGraph.parse({
    version: 1,
    description: 'x',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'S' }],
    flows: [{ id: 'F1', from: 'S', to: 'S', default: 'yes' }],
  });
} catch {
  badDefault = true;
}
assert.equal(badDefault, true, 'non-boolean default rejected');

const overflow = Array.from({ length: EDIT_HISTORY_CAP + 5 }, (_, i) => ({
  timestamp: now,
  prompt: `p${i}`,
  summary: `s${i}`,
}));
const capped = capEditHistory(overflow);
assert.equal(capped.length, EDIT_HISTORY_CAP, 'cap enforced');
assert.equal(capped[0].prompt, `p5`, 'oldest dropped first');
assert.equal(capped[capped.length - 1].prompt, `p${EDIT_HISTORY_CAP + 4}`, 'newest kept');

const appended = appendEditEntry(minimal, { timestamp: now, prompt: 'x', summary: 'y' });
assert.equal(appended.meta.editHistory.length, 1);
assert.equal(appended.meta.updatedAt, now);

let threw = false;
try {
  RichGraph.parse({
    version: 1,
    description: 'x',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'X', type: 'bpmn:BogusType', name: 'X' }],
    flows: [],
  });
} catch {
  threw = true;
}
assert.equal(threw, true, 'invalid NodeType rejected');

console.log('richGraphSchema selfcheck PASS');

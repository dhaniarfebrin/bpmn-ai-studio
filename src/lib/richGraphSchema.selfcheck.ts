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

const extended = RichGraph.parse({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'G', type: 'bpmn:EventBasedGateway', name: 'G' },
    { id: 'T1', type: 'bpmn:IntermediateThrowEvent', name: 'T1', eventDefinition: 'timer' },
    { id: 'C1', type: 'bpmn:IntermediateCatchEvent', name: 'C1', eventDefinition: 'message' },
    { id: 'D', type: 'bpmn:DataObjectReference', name: 'D' },
  ],
  flows: [{ id: 'F1', from: 'D', to: 'T1', kind: 'association' }],
});
assert.equal(extended.elements.length, 4, 'new node types parse');
assert.equal(extended.flows[0].kind, 'association', 'association flow kind parses');
assert.equal(extended.elements[1].eventDefinition, 'timer', 'eventDefinition timer parses');

let badEventDefinition = false;
try {
  RichGraph.parse({
    version: 1,
    description: 'x',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'E1', type: 'bpmn:IntermediateCatchEvent', name: 'E1', eventDefinition: 'bogus' }],
    flows: [],
  });
} catch {
  badEventDefinition = true;
}
assert.equal(badEventDefinition, true, 'bogus eventDefinition rejected');

const artifacts = RichGraph.parse({
  version: 1,
  description: 'Artifacts and link events',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'A', type: 'bpmn:Task', name: 'A', group: 'G1' },
    { id: 'N', type: 'bpmn:TextAnnotation', name: 'Note', text: 'hello' },
    { id: 'DS', type: 'bpmn:DataStoreReference', name: 'Store' },
    { id: 'G1', type: 'bpmn:Group', name: 'Group A' },
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', name: 'Throw', eventDefinition: 'link', linkName: 'L' },
    { id: 'LC', type: 'bpmn:IntermediateCatchEvent', name: 'Catch', eventDefinition: 'link', linkName: 'L' },
  ],
  flows: [
    { id: 'AS', from: 'N', to: 'A', kind: 'association' },
    { id: 'AS2', from: 'DS', to: 'A', kind: 'association' },
  ],
});
assert.equal(artifacts.elements.length, 6, 'artifact and link types parse');
assert.equal(artifacts.elements[0].group, 'G1', 'group membership parses');
assert.equal(artifacts.elements[1].text, 'hello', 'annotation text parses');
assert.equal(artifacts.elements[3].name, 'Group A', 'group name parses');
assert.equal(artifacts.elements[4].eventDefinition, 'link', 'link throw parses');
assert.equal(artifacts.elements[4].linkName, 'L', 'linkName parses');
assert.equal(artifacts.flows[0].kind, 'association', 'association flows parse');

const coverage = RichGraph.parse({
  version: 1,
  description: 'Coverage',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S', eventDefinition: 'signal' },
    { id: 'M', type: 'bpmn:ManualTask', name: 'M', loop: { type: 'standard', condition: 'retry', testBefore: true, maximum: 3 } },
    { id: 'SEND', type: 'bpmn:SendTask', name: 'Send' },
    { id: 'RECV', type: 'bpmn:ReceiveTask', name: 'Receive' },
    { id: 'BR', type: 'bpmn:BusinessRuleTask', name: 'Rule' },
    { id: 'IG', type: 'bpmn:InclusiveGateway', name: 'IG' },
    { id: 'TC', type: 'bpmn:IntermediateCatchEvent', name: 'Timer', eventDefinition: 'timer', timer: { type: 'duration', value: 'PT1H' } },
    { id: 'CC', type: 'bpmn:IntermediateCatchEvent', name: 'Condition', eventDefinition: 'conditional', attributes: { condition: 'stock > 0' } },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E', eventDefinition: 'terminate' },
  ],
  flows: [],
});
assert.equal(coverage.elements.length, 9, 'new node and event types parse');
assert.equal(coverage.elements[1].loop?.type, 'standard', 'standard loop parses');
assert.equal(coverage.elements[6].timer?.value, 'PT1H', 'timer detail parses');
assert.equal(coverage.elements[7].attributes?.condition, 'stock > 0', 'conditional condition parses');
assert.equal(coverage.elements[8].eventDefinition, 'terminate', 'terminate end parses');

let badTimer = false;
try {
  RichGraph.parse({
    version: 1,
    description: 'x',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [{ id: 'T', type: 'bpmn:IntermediateCatchEvent', name: 'T', eventDefinition: 'timer', timer: { type: 'duration', value: '' } }],
    flows: [],
  });
} catch {
  badTimer = true;
}
assert.equal(badTimer, true, 'empty timer value rejected');

assert.equal(RichGraph.parse(minimal).elements.length, 3, 'legacy graph still parses');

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

const containers = RichGraph.parse({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'process' },
  elements: [
    { id: 'SP', type: 'bpmn:SubProcess', name: 'SP' },
    { id: 'C', type: 'bpmn:Task', name: 'C', subprocessId: 'SP' },
    {
      id: 'B',
      type: 'bpmn:BoundaryEvent',
      name: 'B',
      attachedTo: 'C',
      cancelActivity: false,
      eventDefinition: 'timer',
    },
  ],
  flows: [],
});
assert.equal(containers.elements[0].type, 'bpmn:SubProcess', 'subprocess type parses');
assert.equal(containers.elements[1].subprocessId, 'SP', 'subprocessId parses');
assert.equal(containers.elements[2].attachedTo, 'C', 'attachedTo parses');
assert.equal(containers.elements[2].cancelActivity, false, 'cancelActivity false parses');

let badCancelActivity = false;
try {
  RichGraph.parse({
    version: 1,
    description: 'x',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'p', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    elements: [
      { id: 'B', type: 'bpmn:BoundaryEvent', name: 'B', attachedTo: 'X', cancelActivity: 'no' },
    ],
    flows: [],
  });
} catch {
  badCancelActivity = true;
}
assert.equal(badCancelActivity, true, 'non-boolean cancelActivity rejected');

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

import assert from 'node:assert/strict';
import { validateGraphSemantics, type SemanticGraph, type SemanticIssue } from './semanticValidate';

function graph(overrides: Partial<SemanticGraph> = {}): SemanticGraph {
  return {
    process: { id: 'Process_1', kind: 'process' },
    elements: [
      { id: 'S', type: 'bpmn:StartEvent' },
      { id: 'T', type: 'bpmn:Task' },
      { id: 'E', type: 'bpmn:EndEvent' },
    ],
    flows: [
      { id: 'F1', from: 'S', to: 'T' },
      { id: 'F2', from: 'T', to: 'E' },
    ],
    ...overrides,
  };
}

function find(issues: SemanticIssue[], code: string): SemanticIssue | undefined {
  return issues.find((entry) => entry.code === code);
}

function assertCode(issues: SemanticIssue[], code: string, severity: 'error' | 'warning') {
  const entry = find(issues, code);
  assert(entry, `expected ${code}, got ${issues.map((item) => item.code).join(', ') || 'none'}`);
  assert.equal(entry.severity, severity, `${code} severity`);
}

// 1. Baseline: a clean process produces no issues.
assert.deepEqual(validateGraphSemantics(graph()), [], 'valid graph must be clean');

// 2. Duplicate ids across elements.
const duplicate = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(duplicate), 'duplicate-id', 'error');

// 3. Dangling flow endpoints, attachments and subprocess parents.
const dangling = graph({
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'ghost' },
  ],
});
assertCode(validateGraphSemantics(dangling), 'dangling-ref', 'error');

const badAttach = graph({
  elements: [
    ...graph().elements,
    { id: 'B', type: 'bpmn:BoundaryEvent', attachedTo: 'ghost', eventDefinition: 'timer' },
  ],
});
assertCode(validateGraphSemantics(badAttach), 'dangling-ref', 'error');

const badSubprocess = graph({
  elements: [...graph().elements, { id: 'X', type: 'bpmn:Task', subprocessId: 'ghost' }],
});
assertCode(validateGraphSemantics(badSubprocess), 'dangling-ref', 'error');

// 4. Start/end coverage.
const noStart = graph({
  elements: [
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [{ id: 'F1', from: 'T', to: 'E' }],
});
assertCode(validateGraphSemantics(noStart), 'no-start', 'warning');

const twoStarts = graph({
  elements: [
    { id: 'S1', type: 'bpmn:StartEvent' },
    { id: 'S2', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S1', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(twoStarts), 'multiple-start', 'warning');

const noEnd = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
  ],
  flows: [{ id: 'F1', from: 'S', to: 'T' }],
});
assertCode(validateGraphSemantics(noEnd), 'no-end', 'warning');

// 5. A subprocess has its own start/end scope; its children must not be counted
// against the process or pool.
const subprocessScoped = graph({
  elements: [
    ...graph().elements,
    { id: 'SUB', type: 'bpmn:SubProcess' },
    { id: 'SS', type: 'bpmn:StartEvent', subprocessId: 'SUB' },
    { id: 'SE', type: 'bpmn:EndEvent', subprocessId: 'SUB' },
  ],
});
assert.deepEqual(
  validateGraphSemantics(subprocessScoped),
  [],
  'subprocess start/end must not count against the process',
);

// 6. Per-pool coverage; artifact-only pools are empty by this rule.
const pooled = graph({
  process: { id: 'P', kind: 'collaboration' },
  pools: [
    { id: 'Pool_A', name: 'A' },
    { id: 'Pool_B', name: 'B' },
  ],
  lanes: [
    { id: 'Lane_A', poolId: 'Pool_A' },
    { id: 'Lane_B', poolId: 'Pool_B' },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', laneId: 'Lane_A' },
    { id: 'T', type: 'bpmn:Task', laneId: 'Lane_A' },
    { id: 'E', type: 'bpmn:EndEvent', laneId: 'Lane_A' },
    { id: 'T2', type: 'bpmn:Task', laneId: 'Lane_B' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(pooled), 'no-start', 'warning');

const artifactPool = graph({
  process: { id: 'P', kind: 'collaboration' },
  pools: [
    { id: 'Pool_A', name: 'A' },
    { id: 'Pool_B', name: 'B' },
  ],
  lanes: [
    { id: 'Lane_A', poolId: 'Pool_A' },
    { id: 'Lane_B', poolId: 'Pool_B' },
  ],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', laneId: 'Lane_A' },
    { id: 'T', type: 'bpmn:Task', laneId: 'Lane_A' },
    { id: 'E', type: 'bpmn:EndEvent', laneId: 'Lane_A' },
    { id: 'G', type: 'bpmn:Group', laneId: 'Lane_B' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assert(!find(validateGraphSemantics(artifactPool), 'no-start'), 'artifact-only pool needs no start');

// 6. Event definition matrix.
const startLink = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', eventDefinition: 'link' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
});
assertCode(validateGraphSemantics(startLink), 'invalid-event-def', 'error');

const endTimer = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent', eventDefinition: 'timer' },
  ],
});
assertCode(validateGraphSemantics(endTimer), 'invalid-event-def', 'error');

const taskMessage = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task', eventDefinition: 'message' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
});
assertCode(validateGraphSemantics(taskMessage), 'invalid-event-def', 'error');

const signalStart = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', eventDefinition: 'signal' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
});
assert.deepEqual(validateGraphSemantics(signalStart), [], 'signal start must be clean');

const errorEnd = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'E', type: 'bpmn:EndEvent', eventDefinition: 'error' },
  ],
});
assert.deepEqual(validateGraphSemantics(errorEnd), [], 'error end must be clean');

const conditionalCatch = graph({
  elements: [
    ...graph().elements,
    {
      id: 'C',
      type: 'bpmn:IntermediateCatchEvent',
      eventDefinition: 'conditional',
      attributes: { condition: 'stock > 0' },
    },
  ],
});
assert.deepEqual(validateGraphSemantics(conditionalCatch), [], 'conditional catch must be clean');

const timerNoDetail = graph({
  elements: [
    ...graph().elements,
    { id: 'C', type: 'bpmn:IntermediateCatchEvent', eventDefinition: 'timer' },
  ],
});
assertCode(validateGraphSemantics(timerNoDetail), 'timer-no-detail', 'warning');

const conditionalNoCondition = graph({
  elements: [
    ...graph().elements,
    { id: 'C', type: 'bpmn:IntermediateCatchEvent', eventDefinition: 'conditional' },
  ],
});
assertCode(validateGraphSemantics(conditionalNoCondition), 'conditional-no-condition', 'warning');

const boundaryError = graph({
  elements: [
    ...graph().elements,
    {
      id: 'B',
      type: 'bpmn:BoundaryEvent',
      attachedTo: 'T',
      cancelActivity: false,
      eventDefinition: 'error',
    },
  ],
});
assertCode(validateGraphSemantics(boundaryError), 'boundary-error-cancel', 'error');

const loopTask = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task', loop: { type: 'standard' } },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
});
assert.deepEqual(validateGraphSemantics(loopTask), [], 'loop on a task must be clean');

const loopGateway = graph({
  elements: [
    ...graph().elements,
    { id: 'G', type: 'bpmn:ExclusiveGateway', loop: { type: 'standard' } },
  ],
});
assertCode(validateGraphSemantics(loopGateway), 'invalid-loop', 'error');

// 6b. Event subprocesses: one triggered start, no sequence flows.
const eventSubprocessValid = graph({
  elements: [
    ...graph().elements,
    { id: 'EV', type: 'bpmn:SubProcess', triggeredByEvent: true },
    { id: 'ES', type: 'bpmn:StartEvent', subprocessId: 'EV', eventDefinition: 'error' },
    { id: 'ET', type: 'bpmn:Task', subprocessId: 'EV' },
    { id: 'EE', type: 'bpmn:EndEvent', subprocessId: 'EV' },
  ],
  flows: [
    ...graph().flows,
    { id: 'EF1', from: 'ES', to: 'ET' },
    { id: 'EF2', from: 'ET', to: 'EE' },
  ],
});
assert.deepEqual(validateGraphSemantics(eventSubprocessValid), [], 'valid event subprocess must be clean');

const eventSubprocessNoStart = graph({
  elements: [...graph().elements, { id: 'EV', type: 'bpmn:SubProcess', triggeredByEvent: true }],
});
assertCode(validateGraphSemantics(eventSubprocessNoStart), 'event-subprocess-start', 'error');

const eventSubprocessFlow = graph({
  elements: [
    ...graph().elements,
    { id: 'EV', type: 'bpmn:SubProcess', triggeredByEvent: true },
    { id: 'ES', type: 'bpmn:StartEvent', subprocessId: 'EV', eventDefinition: 'error' },
    { id: 'EE', type: 'bpmn:EndEvent', subprocessId: 'EV' },
  ],
  flows: [
    ...graph().flows,
    { id: 'EF1', from: 'ES', to: 'EE' },
    { id: 'EF2', from: 'T', to: 'EV' },
  ],
});
assertCode(validateGraphSemantics(eventSubprocessFlow), 'event-subprocess-flow', 'error');

const normalStartError = graph({
  elements: [...graph().elements, { id: 'ES', type: 'bpmn:StartEvent', eventDefinition: 'error' }],
});
assertCode(validateGraphSemantics(normalStartError), 'invalid-event-def', 'error');

const triggeredTask = graph({
  elements: [...graph().elements, { id: 'X', type: 'bpmn:Task', triggeredByEvent: true }],
});
assertCode(validateGraphSemantics(triggeredTask), 'invalid-event-subprocess', 'error');

// 6c. Participant endpoints are message-only.
const participantValid = graph({
  process: { id: 'P', kind: 'collaboration' },
  pools: [
    { id: 'P1', name: 'One' },
    { id: 'P2', name: 'Two' },
  ],
  lanes: [
    { id: 'L1', poolId: 'P1' },
    { id: 'L2', poolId: 'P2' },
  ],
  elements: [
    { id: 'S1', type: 'bpmn:StartEvent', laneId: 'L1' },
    { id: 'E1', type: 'bpmn:EndEvent', laneId: 'L1' },
    { id: 'S2', type: 'bpmn:StartEvent', laneId: 'L2' },
    { id: 'E2', type: 'bpmn:EndEvent', laneId: 'L2' },
  ],
  flows: [
    { id: 'F1', from: 'S1', to: 'E1' },
    { id: 'F2', from: 'S2', to: 'E2' },
    { id: 'M1', from: 'P1', to: 'S2', kind: 'message' },
    { id: 'M2', from: 'E2', to: 'P2', kind: 'message' },
  ],
});
assert.deepEqual(validateGraphSemantics(participantValid), [], 'valid participant message flows must be clean');

const participantSequence = graph({
  pools: [
    { id: 'P1', name: 'One' },
    { id: 'P2', name: 'Two' },
  ],
  elements: [{ id: 'T', type: 'bpmn:Task' }],
  flows: [{ id: 'F1', from: 'P1', to: 'T', kind: 'sequence' }],
});
assertCode(validateGraphSemantics(participantSequence), 'participant-flow-kind', 'error');

// 6d. Compensation handlers must be activities.
const compensationTask = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task', isForCompensation: true },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
  ],
});
assert(!find(validateGraphSemantics(compensationTask), 'compensation-not-activity'), 'compensation task must be valid');

const compensationGateway = graph({
  elements: [...graph().elements, { id: 'G', type: 'bpmn:ExclusiveGateway', isForCompensation: true }],
});
assertCode(validateGraphSemantics(compensationGateway), 'compensation-not-activity', 'error');

// 7. Boundary hosts and triggers.
const boundaryValid = graph({
  elements: [
    ...graph().elements,
    {
      id: 'B',
      type: 'bpmn:BoundaryEvent',
      attachedTo: 'T',
      eventDefinition: 'timer',
      timer: { type: 'duration', value: 'PT1H' },
    },
  ],
});
assert.deepEqual(validateGraphSemantics(boundaryValid), [], 'valid timer boundary must be clean');

const boundaryBadHost = graph({
  elements: [
    ...graph().elements,
    { id: 'G', type: 'bpmn:ExclusiveGateway' },
    { id: 'B', type: 'bpmn:BoundaryEvent', attachedTo: 'G', eventDefinition: 'timer' },
  ],
});
assertCode(validateGraphSemantics(boundaryBadHost), 'boundary-bad-host', 'error');

const boundaryNoTrigger = graph({
  elements: [...graph().elements, { id: 'B', type: 'bpmn:BoundaryEvent', attachedTo: 'T' }],
});
assertCode(validateGraphSemantics(boundaryNoTrigger), 'boundary-no-trigger', 'warning');

// 8. Link pairs.
const linkBad = graph({
  elements: [
    ...graph().elements,
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link', linkName: 'L1' },
  ],
});
assertCode(validateGraphSemantics(linkBad), 'link-unpaired', 'error');

const linkTwoThrows = graph({
  elements: [
    ...graph().elements,
    { id: 'LT1', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link', linkName: 'L1' },
    { id: 'LT2', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link', linkName: 'L1' },
    { id: 'LC', type: 'bpmn:IntermediateCatchEvent', eventDefinition: 'link', linkName: 'L1' },
  ],
});
assertCode(validateGraphSemantics(linkTwoThrows), 'link-unpaired', 'error');

const linkNoName = graph({
  elements: [
    ...graph().elements,
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link' },
  ],
});
assertCode(validateGraphSemantics(linkNoName), 'link-unpaired', 'error');

const linkValid = graph({
  elements: [
    ...graph().elements,
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link', linkName: 'L1' },
    { id: 'LC', type: 'bpmn:IntermediateCatchEvent', eventDefinition: 'link', linkName: 'L1' },
  ],
});
assert(!find(validateGraphSemantics(linkValid), 'link-unpaired'), 'paired link must be clean');

const linkCrossPool = graph({
  process: { id: 'P', kind: 'collaboration' },
  pools: [
    { id: 'P1', name: 'One' },
    { id: 'P2', name: 'Two' },
  ],
  lanes: [
    { id: 'L1', poolId: 'P1' },
    { id: 'L2', poolId: 'P2' },
  ],
  elements: [
    { id: 'S1', type: 'bpmn:StartEvent', laneId: 'L1' },
    { id: 'E1', type: 'bpmn:EndEvent', laneId: 'L1' },
    { id: 'S2', type: 'bpmn:StartEvent', laneId: 'L2' },
    { id: 'E2', type: 'bpmn:EndEvent', laneId: 'L2' },
    { id: 'LT', type: 'bpmn:IntermediateThrowEvent', eventDefinition: 'link', linkName: 'L', laneId: 'L1' },
    { id: 'LC', type: 'bpmn:IntermediateCatchEvent', eventDefinition: 'link', linkName: 'L', laneId: 'L2' },
  ],
  flows: [
    { id: 'F1', from: 'S1', to: 'E1' },
    { id: 'F2', from: 'S2', to: 'E2' },
  ],
});
assertCode(validateGraphSemantics(linkCrossPool), 'link-cross-pool', 'warning');

// 9. Gateway degrees.
const gatewayNoOut = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'G', type: 'bpmn:ExclusiveGateway' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'G' },
    { id: 'F3', from: 'T', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(gatewayNoOut), 'gateway-no-out', 'error');

const gatewayNoIn = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'T', type: 'bpmn:Task' },
    { id: 'G', type: 'bpmn:ExclusiveGateway' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'T' },
    { id: 'F2', from: 'T', to: 'E' },
    { id: 'F3', from: 'G', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(gatewayNoIn), 'gateway-no-in', 'error');

const degenerate = graph({
  elements: [
    { id: 'S', type: 'bpmn:StartEvent' },
    { id: 'G', type: 'bpmn:ExclusiveGateway' },
    { id: 'E', type: 'bpmn:EndEvent' },
  ],
  flows: [
    { id: 'F1', from: 'S', to: 'G' },
    { id: 'F2', from: 'G', to: 'E' },
  ],
});
assertCode(validateGraphSemantics(degenerate), 'degenerate-gateway', 'warning');

console.log('semanticValidate selfcheck PASS');

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BpmnImportError, importBpmnXml } from './bpmnImport';
import { graphToXml } from './graphToXml';
import { richGraphToRenderGraph } from './richGraphToRender';

function fixture(name: string): string {
  return readFileSync(`src/lib/fixtures/${name}`, 'utf8');
}

async function expectError(xml: string): Promise<string[]> {
  try {
    await importBpmnXml(xml, 'bad.bpmn');
  } catch (error) {
    assert(error instanceof BpmnImportError, 'expected BpmnImportError');
    return error.issues;
  }
  assert.fail('expected import to fail');
}

const twoPools = await importBpmnXml(fixture('twoPool.bpmn'), 'twoPool.bpmn');
assert.equal(twoPools.graph.pools?.length, 2, 'twoPool pools');
assert.equal(twoPools.graph.lanes?.length, 2, 'twoPool lanes');
assert.equal(twoPools.graph.process.kind, 'collaboration', 'twoPool is a collaboration');
assert(twoPools.graph.flows.some((flow) => flow.kind === 'message'), 'twoPool message flow');
assert(
  twoPools.graph.elements.every((element) => element.laneId !== undefined),
  'every twoPool node has a lane',
);

const artifacts = await importBpmnXml(fixture('artifacts.bpmn'), 'artifacts.bpmn');
const annotation = artifacts.graph.elements.find((element) => element.id === 'ann1');
assert.equal(annotation?.type, 'bpmn:TextAnnotation', 'annotation imported');
assert.equal(annotation?.text, 'Long callout text', 'annotation text preserved');
assert(
  artifacts.graph.elements.some((element) => element.id === 'dsr1' && element.name === 'Contract DB'),
  'data store imported',
);
assert(
  artifacts.graph.elements.some(
    (element) => element.id === 'c2' && element.subprocessId === 'sub2',
  ),
  'subprocess child keeps subprocessId',
);
assert.equal(
  artifacts.graph.flows.filter((flow) => flow.kind === 'association').length,
  2,
  'associations imported',
);

const detached = await importBpmnXml(fixture('two-pool-detached.bpmn'), 'two-pool-detached.bpmn');
assert.equal(detached.graph.pools?.length, 2, 'detached pools');
assert.equal(detached.graph.lanes?.length, 2, 'synthetic lane for the lane-less pool');
assert.equal(
  detached.graph.elements.find((element) => element.id === 't1')?.group,
  'Manual Step',
  'group membership imported',
);
assert(
  detached.graph.flows.some((flow) => flow.kind === 'message'),
  'cross-pool message flow imported',
);
assert(detached.warnings.some((warning) => warning.includes('had no lanes')), 'synthetic lane warning');

const link = await importBpmnXml(fixture('link.bpmn'), 'link.bpmn');
const linkThrow = link.graph.elements.find((element) => element.id === 'throw1');
const linkCatch = link.graph.elements.find((element) => element.id === 'catch1');
assert.equal(linkThrow?.eventDefinition, 'link', 'link throw definition');
assert.equal(linkThrow?.linkName, 'LINK_A', 'link throw name');
assert.equal(linkCatch?.linkName, 'LINK_A', 'link catch name');

const contract = await importBpmnXml(fixture('contract-laid-out.bpmn'), 'contract-laid-out.bpmn');
assert.equal(contract.graph.lanes?.length, 3, 'contract lanes');
assert.equal(
  contract.graph.elements.filter((element) => element.type === 'bpmn:DataObjectReference').length,
  4,
  'data object references',
);
assert.equal(
  contract.graph.elements.filter((element) => element.subprocessId === 'subprocess_legal_review')
    .length,
  7,
  'subprocess children',
);
assert(
  contract.graph.flows.some(
    (flow) => flow.id === 'flow_action_no_to_sign_contract' && flow.default === true,
  ),
  'default flow imported',
);
assert(
  contract.graph.flows.some(
    (flow) => flow.id === 'flow_action_yes_to_review_draft_legal' && flow.condition === 'Review required',
  ),
  'condition imported',
);

// Round-trip through our own emitter: ids and flow topology must survive.
const emitted = graphToXml(richGraphToRenderGraph(twoPools.graph));
const roundTrip = await importBpmnXml(emitted, 'roundtrip.bpmn');
const ids = (value: typeof twoPools.graph) => value.elements.map((element) => element.id).sort();
assert.deepEqual(ids(roundTrip.graph), ids(twoPools.graph), 'round-trip element ids');
const flowIds = (value: typeof twoPools.graph) => value.flows.map((flow) => flow.id).sort();
assert.deepEqual(flowIds(roundTrip.graph), flowIds(twoPools.graph), 'round-trip flow ids');
assert.deepEqual(
  roundTrip.graph.pools?.map((pool) => pool.name),
  twoPools.graph.pools?.map((pool) => pool.name),
  'round-trip pools',
);

const coverageXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="s"><bpmn:signalEventDefinition/></bpmn:startEvent><bpmn:manualTask id="m"><bpmn:standardLoopCharacteristics testBefore="true" loopMaximum="3"><bpmn:loopCondition>retry</bpmn:loopCondition></bpmn:standardLoopCharacteristics></bpmn:manualTask><bpmn:sendTask id="send"/><bpmn:receiveTask id="recv"/><bpmn:businessRuleTask id="br"><bpmn:multiInstanceLoopCharacteristics isSequential="true"><bpmn:loopCardinality>3</bpmn:loopCardinality></bpmn:multiInstanceLoopCharacteristics></bpmn:businessRuleTask><bpmn:inclusiveGateway id="ig"/><bpmn:complexGateway id="cg"/><bpmn:task id="comp" isForCompensation="true"/><bpmn:intermediateCatchEvent id="timer"><bpmn:timerEventDefinition><bpmn:timeDuration>PT1H</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:intermediateCatchEvent><bpmn:intermediateCatchEvent id="cond"><bpmn:conditionalEventDefinition><bpmn:condition>stock &gt; 0</bpmn:condition></bpmn:conditionalEventDefinition></bpmn:intermediateCatchEvent><bpmn:boundaryEvent id="boundary" attachedToRef="m" cancelActivity="false"><bpmn:errorEventDefinition/></bpmn:boundaryEvent><bpmn:endEvent id="e"><bpmn:terminateEventDefinition/></bpmn:endEvent></bpmn:process></bpmn:definitions>`;
const coverage = await importBpmnXml(coverageXml, 'coverage.bpmn');
const byId = (id: string) => coverage.graph.elements.find((element) => element.id === id);
assert.equal(byId('m')?.type, 'bpmn:ManualTask', 'manual task imported');
assert.equal(byId('m')?.loop?.type, 'standard', 'standard loop imported');
assert.equal(byId('m')?.loop?.maximum, 3, 'loop maximum imported');
assert.equal(byId('m')?.loop?.condition, 'retry', 'loop condition imported');
assert.equal(byId('send')?.type, 'bpmn:SendTask', 'send task imported');
assert.equal(byId('recv')?.type, 'bpmn:ReceiveTask', 'receive task imported');
assert.equal(byId('br')?.loop?.type, 'sequential', 'multi-instance loop imported');
assert.equal(byId('ig')?.type, 'bpmn:InclusiveGateway', 'inclusive gateway imported');
assert.equal(byId('cg')?.type, 'bpmn:ComplexGateway', 'complex gateway imported');
assert.equal(byId('comp')?.isForCompensation, true, 'compensation handler imported');
assert.deepEqual(byId('timer')?.timer, { type: 'duration', value: 'PT1H' }, 'timer detail imported');
assert.equal(byId('cond')?.attributes?.condition, 'stock > 0', 'conditional condition imported');
assert.equal(byId('boundary')?.eventDefinition, 'error', 'error boundary imported');
assert.equal(byId('boundary')?.cancelActivity, false, 'boundary cancelActivity imported');
assert.equal(byId('s')?.eventDefinition, 'signal', 'signal start imported');
assert.equal(byId('e')?.eventDefinition, 'terminate', 'terminate end imported');

const coverageRoundTrip = await importBpmnXml(
  graphToXml(richGraphToRenderGraph(coverage.graph)),
  'coverage-roundtrip.bpmn',
);
const byRoundTripId = (id: string) =>
  coverageRoundTrip.graph.elements.find((element) => element.id === id);
assert.equal(byRoundTripId('m')?.loop?.type, 'standard', 'loop survives round-trip');
assert.equal(byRoundTripId('m')?.loop?.maximum, 3, 'loop maximum survives round-trip');
assert.deepEqual(byRoundTripId('timer')?.timer, { type: 'duration', value: 'PT1H' }, 'timer survives round-trip');
assert.equal(byRoundTripId('cond')?.attributes?.condition, 'stock > 0', 'condition survives round-trip');
assert.equal(byRoundTripId('boundary')?.eventDefinition, 'error', 'error boundary survives round-trip');
assert.equal(byRoundTripId('s')?.eventDefinition, 'signal', 'signal start survives round-trip');
assert.equal(byRoundTripId('cg')?.type, 'bpmn:ComplexGateway', 'complex gateway survives round-trip');
assert.equal(byRoundTripId('comp')?.isForCompensation, true, 'compensation handler survives round-trip');

const callXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:callActivity id="call" name="Call review" calledElement="OtherProcess"><bpmn:standardLoopCharacteristics testBefore="true" /></bpmn:callActivity></bpmn:process></bpmn:definitions>`;
const call = await importBpmnXml(callXml, 'call.bpmn');
const callNode = call.graph.elements.find((element) => element.id === 'call');
assert.equal(callNode?.type, 'bpmn:CallActivity', 'call activity imported');
assert.equal(callNode?.calledElement, 'OtherProcess', 'calledElement imported');
assert.equal(callNode?.loop?.type, 'standard', 'call activity loop imported');
const callRoundTrip = await importBpmnXml(
  graphToXml(richGraphToRenderGraph(call.graph)),
  'call-roundtrip.bpmn',
);
const callRoundTripNode = callRoundTrip.graph.elements.find((element) => element.id === 'call');
assert.equal(callRoundTripNode?.type, 'bpmn:CallActivity', 'call activity survives round-trip');
assert.equal(callRoundTripNode?.calledElement, 'OtherProcess', 'calledElement survives round-trip');
assert.equal(callRoundTripNode?.loop?.type, 'standard', 'call activity loop survives round-trip');

const nestedBoundaryXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:subProcess id="sp"><bpmn:startEvent id="ss"/><bpmn:task id="t"/><bpmn:boundaryEvent id="b" attachedToRef="t"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent><bpmn:endEvent id="be"/><bpmn:endEvent id="se"/><bpmn:sequenceFlow id="f1" sourceRef="ss" targetRef="t"/><bpmn:sequenceFlow id="f2" sourceRef="t" targetRef="se"/><bpmn:sequenceFlow id="f3" sourceRef="b" targetRef="be"/></bpmn:subProcess><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="f4" sourceRef="s" targetRef="sp"/><bpmn:sequenceFlow id="f5" sourceRef="sp" targetRef="e"/></bpmn:process></bpmn:definitions>`;
const nested = await importBpmnXml(nestedBoundaryXml, 'nested-boundary.bpmn');
const nestedBoundary = nested.graph.elements.find((element) => element.id === 'b');
assert.equal(nestedBoundary?.attachedTo, 't', 'nested boundary host imported');
assert.equal(nestedBoundary?.subprocessId, undefined, 'nested boundary has no subprocessId');
assert(nested.graph.flows.some((flow) => flow.id === 'f3'), 'nested boundary flow kept');
const nestedXml = graphToXml(richGraphToRenderGraph(nested.graph));
assert(/<bpmn:subProcess id="sp"[^>]*>[\s\S]*<bpmn:boundaryEvent id="b"/.test(nestedXml), 'nested boundary emitted inside subprocess');
const nestedRoundTrip = await importBpmnXml(nestedXml, 'nested-boundary-roundtrip.bpmn');
const nestedRoundTripBoundary = nestedRoundTrip.graph.elements.find((element) => element.id === 'b');
assert.equal(nestedRoundTripBoundary?.attachedTo, 't', 'nested boundary survives round-trip');
assert(nestedRoundTrip.graph.flows.some((flow) => flow.id === 'f3'), 'nested boundary flow survives round-trip');

const nestedLaneXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:laneSet id="ls"><bpmn:lane id="outer" name="Outer"><bpmn:flowNodeRef>s</bpmn:flowNodeRef><bpmn:childLaneSet id="cls"><bpmn:lane id="inner_a" name="Inner A"><bpmn:flowNodeRef>t</bpmn:flowNodeRef></bpmn:lane><bpmn:lane id="inner_b" name="Inner B"><bpmn:flowNodeRef>e</bpmn:flowNodeRef></bpmn:lane></bpmn:childLaneSet></bpmn:lane></bpmn:laneSet><bpmn:startEvent id="s"/><bpmn:task id="t"/><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="t"/><bpmn:sequenceFlow id="f2" sourceRef="t" targetRef="e"/></bpmn:process></bpmn:definitions>`;
const nestedLanes = await importBpmnXml(nestedLaneXml, 'nested-lanes.bpmn');
const laneById = (graph: typeof nestedLanes.graph, id: string) =>
  graph.lanes?.find((lane) => lane.id === id);
assert.equal(laneById(nestedLanes.graph, 'inner_a')?.parentLaneId, 'outer', 'nested lane parent imported');
assert.equal(laneById(nestedLanes.graph, 'inner_a')?.order, 0, 'nested lane order imported');
assert.equal(laneById(nestedLanes.graph, 'inner_b')?.order, 1, 'nested lane sibling order imported');
assert.equal(nestedLanes.graph.elements.find((element) => element.id === 't')?.laneId, 'inner_a', 'nested lane membership imported');
const nestedLaneRoundTrip = await importBpmnXml(
  graphToXml(richGraphToRenderGraph(nestedLanes.graph)),
  'nested-lanes-roundtrip.bpmn',
);
assert.equal(laneById(nestedLaneRoundTrip.graph, 'inner_a')?.parentLaneId, 'outer', 'nested lane parent survives round-trip');
assert.equal(laneById(nestedLaneRoundTrip.graph, 'inner_b')?.order, 1, 'nested lane sibling order survives round-trip');

const transactionXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:transaction id="tx" name="Book" method="##Compensate" protocol="WS"><bpmn:startEvent id="ts"/><bpmn:task id="tt"/><bpmn:endEvent id="te"/><bpmn:sequenceFlow id="tf1" sourceRef="ts" targetRef="tt"/><bpmn:sequenceFlow id="tf2" sourceRef="tt" targetRef="te"/></bpmn:transaction><bpmn:endEvent id="e"/><bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="tx"/><bpmn:sequenceFlow id="f2" sourceRef="tx" targetRef="e"/></bpmn:process></bpmn:definitions>`;
const transaction = await importBpmnXml(transactionXml, 'transaction.bpmn');
const transactionNode = transaction.graph.elements.find((element) => element.id === 'tx');
assert.equal(transactionNode?.type, 'bpmn:Transaction', 'transaction imported');
assert.deepEqual(transactionNode?.transaction, { method: '##Compensate', protocol: 'WS' }, 'transaction details imported');
assert.equal(
  transaction.graph.elements.find((element) => element.id === 'tt')?.subprocessId,
  'tx',
  'transaction child keeps subprocessId',
);
const transactionRoundTrip = await importBpmnXml(
  graphToXml(richGraphToRenderGraph(transaction.graph)),
  'transaction-roundtrip.bpmn',
);
const transactionRoundTripNode = transactionRoundTrip.graph.elements.find((element) => element.id === 'tx');
assert.equal(transactionRoundTripNode?.type, 'bpmn:Transaction', 'transaction survives round-trip');
assert.deepEqual(transactionRoundTripNode?.transaction, { method: '##Compensate', protocol: 'WS' }, 'transaction details survive round-trip');
assert.equal(
  transactionRoundTrip.graph.elements.find((element) => element.id === 'tt')?.subprocessId,
  'tx',
  'transaction child survives round-trip',
);

const eventSubprocessXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="s"/><bpmn:task id="t"/><bpmn:endEvent id="e"/><bpmn:subProcess id="ev" triggeredByEvent="true"><bpmn:startEvent id="es"><bpmn:errorEventDefinition/></bpmn:startEvent><bpmn:task id="et"/><bpmn:endEvent id="ee"/><bpmn:sequenceFlow id="ef1" sourceRef="es" targetRef="et"/><bpmn:sequenceFlow id="ef2" sourceRef="et" targetRef="ee"/></bpmn:subProcess><bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="t"/><bpmn:sequenceFlow id="f2" sourceRef="t" targetRef="e"/></bpmn:process></bpmn:definitions>`;
const eventSubprocess = await importBpmnXml(eventSubprocessXml, 'event-subprocess.bpmn');
const eventSubprocessNode = eventSubprocess.graph.elements.find((element) => element.id === 'ev');
assert.equal(eventSubprocessNode?.triggeredByEvent, true, 'event subprocess imported');
assert.equal(
  eventSubprocess.graph.elements.find((element) => element.id === 'es')?.eventDefinition,
  'error',
  'event subprocess start trigger imported',
);
const eventSubprocessRoundTrip = await importBpmnXml(
  graphToXml(richGraphToRenderGraph(eventSubprocess.graph)),
  'event-subprocess-roundtrip.bpmn',
);
const eventSubprocessRoundTripNode = eventSubprocessRoundTrip.graph.elements.find(
  (element) => element.id === 'ev',
);
assert.equal(eventSubprocessRoundTripNode?.triggeredByEvent, true, 'event subprocess survives round-trip');
assert.equal(
  eventSubprocessRoundTrip.graph.elements.find((element) => element.id === 'es')?.eventDefinition,
  'error',
  'event subprocess start trigger survives round-trip',
);

const participantFlowXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:collaboration id="c"><bpmn:participant id="p1" name="One" processRef="pr1"/><bpmn:participant id="p2" name="Two" processRef="pr2"/><bpmn:messageFlow id="m1" sourceRef="p1" targetRef="t2"/><bpmn:messageFlow id="m2" sourceRef="t2" targetRef="p2"/></bpmn:collaboration><bpmn:process id="pr1"><bpmn:startEvent id="s1"/><bpmn:task id="t1"/><bpmn:endEvent id="e1"/><bpmn:sequenceFlow id="f1" sourceRef="s1" targetRef="t1"/><bpmn:sequenceFlow id="f2" sourceRef="t1" targetRef="e1"/></bpmn:process><bpmn:process id="pr2"><bpmn:startEvent id="s2"/><bpmn:task id="t2"/><bpmn:endEvent id="e2"/><bpmn:sequenceFlow id="f3" sourceRef="s2" targetRef="t2"/><bpmn:sequenceFlow id="f4" sourceRef="t2" targetRef="e2"/></bpmn:process></bpmn:definitions>`;
const participantFlow = await importBpmnXml(participantFlowXml, 'participant-flow.bpmn');
const participantFlows = participantFlow.graph.flows.filter((flow) => flow.kind === 'message');
assert.equal(participantFlows.length, 2, 'participant message flows imported');
assert(participantFlow.graph.flows.some((flow) => flow.id === 'm1' && flow.from === 'p1' && flow.to === 't2'), 'participant source kept');
const participantXmlOut = graphToXml(richGraphToRenderGraph(participantFlow.graph));
assert(participantXmlOut.includes('<bpmn:messageFlow id="m1" sourceRef="Participant_1" targetRef="t2" />'), 'participant message flow emitted');
const participantRoundTrip = await importBpmnXml(participantXmlOut, 'participant-flow-roundtrip.bpmn');
assert.equal(
  participantRoundTrip.graph.flows.filter((flow) => flow.kind === 'message').length,
  2,
  'participant message flows survive round-trip',
);
assert(participantRoundTrip.graph.flows.some((flow) => flow.id === 'm1' && flow.from === 'Participant_1'), 'participant endpoint survives round-trip');

const partialXml = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:process id="p"><bpmn:startEvent id="ps"/><bpmn:task id="pt"/><bpmn:adHocSubProcess id="adhoc"/><bpmn:sequenceFlow id="pf1" sourceRef="ps" targetRef="pt"/><bpmn:sequenceFlow id="pf2" sourceRef="pt" targetRef="adhoc"/></bpmn:process></bpmn:definitions>`;
const partial = await importBpmnXml(partialXml, 'partial.bpmn');
assert(
  partial.skipped.some((entry) => entry.includes('adhoc') && entry.includes('AdHocSubProcess')),
  'unsupported node reported as skipped',
);
assert.deepEqual(
  partial.graph.elements.map((element) => element.id).sort(),
  ['ps', 'pt'],
  'supported elements kept next to a skipped node',
);
assert.deepEqual(
  partial.graph.flows.map((flow) => flow.id),
  ['pf1'],
  'flow to a skipped node dropped',
);
assert(partial.skipped.some((entry) => entry.includes('pf2')), 'dropped flow reported');

const crossPool = await expectError(
  `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"><bpmn:collaboration id="c"><bpmn:participant id="p1" processRef="pr1"/><bpmn:participant id="p2" processRef="pr2"/></bpmn:collaboration><bpmn:process id="pr1"><bpmn:startEvent id="s1"/><bpmn:task id="t1"/><bpmn:endEvent id="e1"/><bpmn:sequenceFlow id="f1" sourceRef="s1" targetRef="t1"/><bpmn:sequenceFlow id="f2" sourceRef="t1" targetRef="t2"/></bpmn:process><bpmn:process id="pr2"><bpmn:startEvent id="s2"/><bpmn:task id="t2"/><bpmn:endEvent id="e2"/></bpmn:process></bpmn:definitions>`,
);
assert(crossPool.some((issue) => issue.includes('crosses pools')), 'cross-pool sequence rejected');

const noProcess = await expectError(
  `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d"/>`,
);
assert(noProcess.some((issue) => issue.includes('no bpmn:process')), 'empty definitions rejected');

console.log('bpmnImport selfcheck PASS');

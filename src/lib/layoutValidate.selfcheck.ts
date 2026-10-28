import { readFile } from 'node:fs/promises';
import { autoLayoutXml } from './autoLayout';
import { validateLayoutXml } from './layoutValidate';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`layoutValidate selfcheck FAIL: ${msg}`);
}

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

function miniXml(opts: { diagonal?: boolean; obstacle?: boolean; reverseParticipants?: boolean }): string {
  const waypoints = opts.diagonal
    ? '<di:waypoint x="160" y="90" /><di:waypoint x="400" y="120" />'
    : '<di:waypoint x="160" y="90" /><di:waypoint x="400" y="90" />';
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_mini" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_mini">
    <bpmn:participant id="Participant_1" processRef="Process_1" />
    <bpmn:participant id="Participant_2" processRef="Process_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_1">
        <bpmn:flowNodeRef>Task_1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_2</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:task id="Task_1" />
    <bpmn:task id="Task_2" />
    ${opts.obstacle ? '<bpmn:task id="Task_3" />' : ''}
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_1" targetRef="Task_2" />
  </bpmn:process>
  <bpmn:process id="Process_2" isExecutable="false" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_mini">
      <bpmndi:BPMNShape id="Shape_P1" bpmnElement="Participant_1">
        <dc:Bounds x="0" y="${opts.reverseParticipants ? 200 : 0}" width="600" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_P2" bpmnElement="Participant_2">
        <dc:Bounds x="0" y="${opts.reverseParticipants ? 0 : 200}" width="600" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_L1" bpmnElement="Lane_1">
        <dc:Bounds x="30" y="0" width="570" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_T1" bpmnElement="Task_1">
        <dc:Bounds x="60" y="50" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_T2" bpmnElement="Task_2">
        <dc:Bounds x="400" y="50" width="100" height="80" />
      </bpmndi:BPMNShape>
      ${
        opts.obstacle
          ? '<bpmndi:BPMNShape id="Shape_T3" bpmnElement="Task_3"><dc:Bounds x="250" y="50" width="100" height="80" /></bpmndi:BPMNShape>'
          : ''
      }
      <bpmndi:BPMNEdge id="Edge_F1" bpmnElement="Flow_1">${waypoints}</bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const twoPool = await validateLayoutXml(await fixture('twoPool.bpmn'));
assert(twoPool.ok, `twoPool fixture should pass: ${JSON.stringify(twoPool.issues)}`);

const rich = await validateLayoutXml(await fixture('rich.bpmn'));
assert(rich.ok, `rich fixture should pass: ${JSON.stringify(rich.issues)}`);

// New artifact fixtures: auto-layout then validate the generated DI.
for (const name of ['artifacts.bpmn', 'two-pool-detached.bpmn', 'link.bpmn', 'participant-order.bpmn', 'participant-order-swapped.bpmn', 'black-box-pool.bpmn']) {
  const layout = await autoLayoutXml(await fixture(name));
  assert(layout.ok, `${name}: layout failed — ${layout.ok ? '' : layout.error}`);
  if (!layout.ok) throw new Error('unreachable');
  const validation = await validateLayoutXml(layout.xml);
  assert(validation.ok, `${name}: layout validation failed — ${JSON.stringify(validation.issues)}`);
  assert(validation.issues.length === 0, `${name}: unexpected issues ${JSON.stringify(validation.issues)}`);
}

// Geometry checks only run on laid-out output; the semantic fixture has no DI.
const richLaidOut = await validateLayoutXml(await fixture('rich-laid-out.bpmn'));
assert(richLaidOut.ok, `rich laid-out fixture should pass: ${JSON.stringify(richLaidOut.issues)}`);

// Real three-lane contract diagram: internal subprocess edges and a data object
// outside its lane are legal, not crossings.
const contractLaidOut = await validateLayoutXml(await fixture('contract-laid-out.bpmn'));
assert(
  contractLaidOut.ok,
  `contract laid-out fixture should pass: ${JSON.stringify(contractLaidOut.issues)}`,
);

const gap = await validateLayoutXml(miniXml({}));
assert(!gap.ok, 'zero pool gap should fail');
assert(gap.issues.some((i) => i.code === 'pool-gap'), `expected pool-gap, got ${JSON.stringify(gap.issues)}`);

const diagonal = await validateLayoutXml(miniXml({ diagonal: true }));
assert(!diagonal.ok, 'diagonal edge should fail');
assert(
  diagonal.issues.some((i) => i.code === 'edge-diagonal'),
  `expected edge-diagonal, got ${JSON.stringify(diagonal.issues)}`,
);

const through = await validateLayoutXml(miniXml({ obstacle: true }));
assert(!through.ok, 'edge through shape should fail');
assert(
  through.issues.some((i) => i.code === 'edge-through-shape'),
  `expected edge-through-shape, got ${JSON.stringify(through.issues)}`,
);

const reversed = await validateLayoutXml(miniXml({ reverseParticipants: true }));
assert(
  reversed.issues.some((i) => i.code === 'participant-order'),
  `expected participant-order, got ${JSON.stringify(reversed.issues)}`,
);

const subprocessDefinitions = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_sub" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="P" isExecutable="false">
    <bpmn:subProcess id="sub">
      <bpmn:startEvent id="c1" />
      <bpmn:task id="c2" />
    </bpmn:subProcess>
  </bpmn:process>`;

const outsideSubprocess = `${subprocessDefinitions}
  <bpmndi:BPMNDiagram id="D1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="P">
      <bpmndi:BPMNShape id="Shape_sub" bpmnElement="sub"><dc:Bounds x="0" y="0" width="300" height="200" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_c1" bpmnElement="c1"><dc:Bounds x="10" y="10" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_c2" bpmnElement="c2"><dc:Bounds x="500" y="10" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
const outsideResult = await validateLayoutXml(outsideSubprocess);
assert(
  outsideResult.issues.some((i) => i.code === 'subprocess-child-outside'),
  `expected subprocess-child-outside, got ${JSON.stringify(outsideResult.issues)}`,
);

const nestedPlaneOverlap = `${subprocessDefinitions}
  <bpmndi:BPMNDiagram id="D1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="P">
      <bpmndi:BPMNShape id="Shape_sub" bpmnElement="sub"><dc:Bounds x="0" y="0" width="300" height="200" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="D2">
    <bpmndi:BPMNPlane id="Plane_2" bpmnElement="sub">
      <bpmndi:BPMNShape id="Shape_c1" bpmnElement="c1"><dc:Bounds x="10" y="10" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Shape_c2" bpmnElement="c2"><dc:Bounds x="50" y="50" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
const nestedOverlapResult = await validateLayoutXml(nestedPlaneOverlap);
assert(
  nestedOverlapResult.issues.some((i) => i.code === 'subprocess-child-overlap'),
  `expected subprocess-child-overlap, got ${JSON.stringify(nestedOverlapResult.issues)}`,
);

const broken = await validateLayoutXml('<bpmn:definitions');
assert(!broken.ok && broken.issues[0]?.code === 'parse-error', 'malformed XML should report parse-error');

console.log('layoutValidate selfcheck PASS');

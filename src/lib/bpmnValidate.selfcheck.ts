// @ts-expect-error - bpmn-moddle 10 ships no type declarations
import { BpmnModdle } from 'bpmn-moddle';
import { validateBpmnXml } from './bpmnValidate';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`bpmnValidate selfcheck FAIL: ${msg}`);
}

const NS =
  'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

const twoPool = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_1">
    <bpmn:participant id="Participant_1" name="Pool A" processRef="Process_1" />
    <bpmn:participant id="Participant_2" name="Pool B" processRef="Process_2" />
  </bpmn:collaboration>
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="Start_1" />
    <bpmn:task id="Task_1" name="Do A" />
    <bpmn:endEvent id="End_1" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_1" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="End_1" />
  </bpmn:process>
  <bpmn:process id="Process_2" isExecutable="false">
    <bpmn:startEvent id="Start_2" />
    <bpmn:task id="Task_2" name="Do B" />
    <bpmn:endEvent id="End_2" />
    <bpmn:sequenceFlow id="Flow_3" sourceRef="Start_2" targetRef="Task_2" />
    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_2" targetRef="End_2" />
  </bpmn:process>
</bpmn:definitions>`;

const danglingTarget = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="Start_1" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Missing_1" />
  </bpmn:process>
</bpmn:definitions>`;

const duplicateIds = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="First" />
    <bpmn:task id="Task_1" name="Second" />
  </bpmn:process>
</bpmn:definitions>`;

const twoDefaults = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="Start_1" />
    <bpmn:exclusiveGateway id="Gateway_1" default="Flow_1" />
    <bpmn:task id="Task_1" />
    <bpmn:task id="Task_2" />
    <bpmn:sequenceFlow id="Flow_0" sourceRef="Start_1" targetRef="Gateway_1" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Gateway_1" targetRef="Task_1" default="true" />
    <bpmn:sequenceFlow id="Flow_2" sourceRef="Gateway_1" targetRef="Task_2" default="true" />
  </bpmn:process>
</bpmn:definitions>`;

const moddle = new BpmnModdle();

const valid = await validateBpmnXml(twoPool, moddle);
assert(valid.ok, `valid 2-pool XML should pass, warnings: ${JSON.stringify(valid.warnings)}`);
assert(valid.warnings.length === 0, `valid 2-pool XML should have zero warnings, got ${valid.warnings.length}`);

const dangling = await validateBpmnXml(danglingTarget, moddle);
assert(!dangling.ok, 'dangling targetRef should fail');
assert(dangling.warnings.length > 0, 'dangling targetRef should produce warnings');

const dup = await validateBpmnXml(duplicateIds, moddle);
assert(!dup.ok, 'duplicate ids should fail');
assert(dup.warnings.length > 0, 'duplicate ids should produce warnings');

const defaults = await validateBpmnXml(twoDefaults, moddle);
assert(!defaults.ok, 'gateway with two default flows should fail');
assert(
  defaults.warnings.some((w) => w.includes('default outgoing flows')),
  `expected multi-default warning, got ${JSON.stringify(defaults.warnings)}`,
);

console.log('bpmnValidate selfcheck OK');

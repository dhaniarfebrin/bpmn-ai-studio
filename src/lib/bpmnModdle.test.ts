import { BpmnModdle } from 'bpmn-moddle';
import camundaDescriptor from 'camunda-bpmn-moddle/resources/camunda.json';
import zeebeDescriptor from 'zeebe-bpmn-moddle/resources/zeebe.json';
import { describe, expect, it } from 'vitest';
import { createModdle, detectTarget, moddleExtensionsFor } from './bpmnModdle';
import { importBpmnXml } from './bpmnImport';

const BPMN = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';
const CAMUNDA = 'xmlns:camunda="http://camunda.org/schema/1.0/bpmn"';
const ZEEBE = 'xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"';
const MODELER = 'xmlns:modeler="http://camunda.org/schema/modeler/1.0"';

const definitions = (attrs: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} ${attrs} id="Defs_1">
  <bpmn:process id="Process_1">${body}</bpmn:process>
</bpmn:definitions>`;

const PLAIN = definitions('', '<bpmn:task id="T" name="Do" />');

const C7_BODY = `
    <bpmn:startEvent id="S" />
    <bpmn:userTask id="U" name="Approve" camunda:assignee="demo" camunda:asyncBefore="true">
      <bpmn:extensionElements>
        <camunda:properties><camunda:property name="k" value="v" /></camunda:properties>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:sequenceFlow id="F" sourceRef="S" targetRef="U" />`;
const C7 = definitions(CAMUNDA, C7_BODY);

const C8_BODY = `
    <bpmn:startEvent id="S" />
    <bpmn:serviceTask id="U" name="Pay">
      <bpmn:extensionElements>
        <zeebe:taskDefinition type="pay" retries="3" />
      </bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:sequenceFlow id="F" sourceRef="S" targetRef="U" />`;
const C8 = definitions(ZEEBE, C8_BODY);

describe('detectTarget', () => {
  it('reads plain BPMN as none', () => {
    expect(detectTarget(PLAIN)).toBe('none');
  });

  it('reads the camunda namespace as c7', () => {
    expect(detectTarget(C7)).toBe('c7');
  });

  it('reads the zeebe namespace as c8', () => {
    expect(detectTarget(C8)).toBe('c8');
  });

  it('follows the namespace under any prefix', () => {
    const xml = definitions('xmlns:cam="http://camunda.org/schema/1.0/bpmn"', '<bpmn:task id="T" cam:assignee="a" />');
    expect(detectTarget(xml)).toBe('c7');
  });

  it('prefers modeler:executionPlatform over the namespaces', () => {
    const c7 = definitions(
      `${MODELER} ${CAMUNDA} ${ZEEBE} modeler:executionPlatform="Camunda Platform"`,
      '<bpmn:task id="T" />',
    );
    const c8 = definitions(
      `${MODELER} ${CAMUNDA} modeler:executionPlatform="Camunda Cloud"`,
      '<bpmn:task id="T" camunda:assignee="a" />',
    );
    expect(detectTarget(c7)).toBe('c7');
    expect(detectTarget(c8)).toBe('c8');
  });

  it('uses executionPlatform even when no namespace is declared', () => {
    const xml = definitions(`${MODELER} modeler:executionPlatform="Camunda Cloud"`, '<bpmn:task id="T" />');
    expect(detectTarget(xml)).toBe('c8');
  });

  it('ignores an unknown executionPlatform value', () => {
    const xml = definitions(`${MODELER} ${CAMUNDA} modeler:executionPlatform="Other"`, '<bpmn:task id="T" camunda:assignee="a" />');
    expect(detectTarget(xml)).toBe('c7');
  });

  it('picks the namespace used more when both are declared without executionPlatform', () => {
    const mostlyZeebe = definitions(
      `${CAMUNDA} ${ZEEBE}`,
      `<bpmn:serviceTask id="A"><bpmn:extensionElements><zeebe:taskDefinition type="x" /><zeebe:ioMapping><zeebe:input source="=a" target="b" /></zeebe:ioMapping></bpmn:extensionElements></bpmn:serviceTask>
       <bpmn:task id="B" camunda:asyncBefore="true" />`,
    );
    const mostlyCamunda = definitions(
      `${ZEEBE} ${CAMUNDA}`,
      '<bpmn:task id="A" camunda:asyncBefore="true" camunda:asyncAfter="true" /><bpmn:serviceTask id="B"><bpmn:extensionElements><zeebe:taskDefinition type="x" /></bpmn:extensionElements></bpmn:serviceTask>',
    );
    expect(detectTarget(mostlyZeebe)).toBe('c8');
    expect(detectTarget(mostlyCamunda)).toBe('c7');
  });

  it('breaks a tie by declaration order', () => {
    const camundaFirst = definitions(`${CAMUNDA} ${ZEEBE}`, '<bpmn:task id="T" />');
    const zeebeFirst = definitions(`${ZEEBE} ${CAMUNDA}`, '<bpmn:task id="T" />');
    expect(detectTarget(camundaFirst)).toBe('c7');
    expect(detectTarget(zeebeFirst)).toBe('c8');
  });

  it('counts prefixes on element and attribute names only, not documentation text (T10)', () => {
    const chatty = definitions(
      `${CAMUNDA} ${ZEEBE}`,
      `<bpmn:documentation>camunda:a camunda:b camunda:c camunda:d</bpmn:documentation>
       <!-- camunda:e camunda:f camunda:g -->
       <bpmn:serviceTask id="T" name="camunda:x camunda:y camunda:z"><bpmn:extensionElements><zeebe:taskDefinition type="a" /></bpmn:extensionElements></bpmn:serviceTask>`,
    );
    expect(detectTarget(chatty)).toBe('c8');
    // The same names written as markup do count.
    const real = definitions(`${CAMUNDA} ${ZEEBE}`, '<bpmn:userTask id="T" camunda:assignee="a" camunda:asyncBefore="true"><bpmn:extensionElements><zeebe:taskDefinition type="a" /></bpmn:extensionElements></bpmn:userTask>');
    expect(detectTarget(real)).toBe('c7');
  });

  it.each([
    ['Camunda Platform', 'c7'],
    ['Camunda Platform 7', 'c7'],
    ['Camunda Platform 7.20', 'c7'],
    ['camunda platform 8', 'c8'],
    ['Camunda Cloud', 'c8'],
    ['Camunda Cloud 8', 'c8'],
  ])('reads the platform value %j with a version as %s', (platform, expected) => {
    const xml = definitions(`${CAMUNDA} ${ZEEBE} ${MODELER} modeler:executionPlatform="${platform}"`, '<bpmn:task id="T" />');
    expect(detectTarget(xml)).toBe(expected);
  });

  it('ignores a platform value it does not know and falls back to the namespaces', () => {
    const xml = definitions(`${ZEEBE} ${MODELER} modeler:executionPlatform="Something Else 9"`, '<bpmn:task id="T" />');
    expect(detectTarget(xml)).toBe('c8');
  });

  it('reads unparsable input as none', () => {
    expect(detectTarget('')).toBe('none');
    expect(detectTarget('not xml')).toBe('none');
  });
});

describe('moddleExtensionsFor', () => {
  it('returns only the package of the target', () => {
    expect(moddleExtensionsFor('none')).toEqual({});
    expect(moddleExtensionsFor('c7')).toEqual({ camunda: camundaDescriptor });
    expect(moddleExtensionsFor('c8')).toEqual({ zeebe: zeebeDescriptor });
  });
});

describe('createModdle', () => {
  it('parses a camunda: diagram for c7 without warnings and types the extensions', async () => {
    const { rootElement, warnings } = await createModdle('c7').fromXML(C7);
    expect(warnings).toEqual([]);
    const process = (rootElement.rootElements as Array<Record<string, unknown>>)[0];
    const task = (process.flowElements as Array<Record<string, unknown>>).find((el) => el.id === 'U')!;
    expect(task.assignee).toBe('demo');
    expect(task.asyncBefore).toBe(true);
    const values = (task.extensionElements as { values: Array<{ $type: string }> }).values;
    expect(values[0].$type).toBe('camunda:Properties');
  });

  it('parses a zeebe: diagram for c8 without warnings and types the extensions', async () => {
    const { rootElement, warnings } = await createModdle('c8').fromXML(C8);
    expect(warnings).toEqual([]);
    const process = (rootElement.rootElements as Array<Record<string, unknown>>)[0];
    const task = (process.flowElements as Array<Record<string, unknown>>).find((el) => el.id === 'U')!;
    const [definition] = (task.extensionElements as { values: Array<Record<string, unknown>> }).values;
    expect(definition.$type).toBe('zeebe:TaskDefinition');
    expect(definition.type).toBe('pay');
  });

  it('none is plain BPMN: foreign attributes stay untyped', async () => {
    const { rootElement, warnings } = await createModdle('none').fromXML(C7);
    expect(warnings).toEqual([]);
    const process = (rootElement.rootElements as Array<Record<string, unknown>>)[0];
    const task = (process.flowElements as Array<Record<string, unknown>>).find((el) => el.id === 'U')!;
    expect(task.assignee).toBeUndefined();
    expect((task.$attrs as Record<string, string>)['camunda:assignee']).toBe('demo');
  });

  // Design reason for one target per diagram: both packages define `modelerTemplate`
  // on bpmn:BaseElement, so a moddle with both cannot read <bpmn:process>. If this
  // test starts failing, the packages stopped clashing and the single-target rule
  // can be revisited.
  it('cannot register camunda and zeebe together', async () => {
    const both = new BpmnModdle({ camunda: camundaDescriptor, zeebe: zeebeDescriptor });
    const { warnings } = await both.fromXML(PLAIN);
    expect(JSON.stringify(warnings)).toContain('property <modelerTemplate> already defined');
    expect(JSON.stringify(warnings)).toContain('unparsable content <bpmn:process>');
  });
});

describe('importBpmnXml with an execution target', () => {
  it('imports plain BPMN as before', async () => {
    const { graph, warnings } = await importBpmnXml(PLAIN);
    expect(warnings).toEqual([]);
    expect(graph.elements.map((el) => el.id)).toEqual(['T']);
  });

  it('imports c7 and c8 diagrams through their own moddle', async () => {
    for (const xml of [C7, C8]) {
      const { graph, skipped } = await importBpmnXml(xml);
      expect(skipped).toEqual([]);
      expect(graph.elements.map((el) => el.id)).toEqual(['S', 'U']);
      expect(graph.flows.map((flow) => flow.id)).toEqual(['F']);
    }
  });
});

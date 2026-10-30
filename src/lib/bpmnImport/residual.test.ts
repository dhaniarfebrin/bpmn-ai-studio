import { describe, expect, it } from 'vitest';
import { createModdle, detectTarget } from '../bpmnModdle';
import { OWNED } from '../extFormat';
import { createResiduals, type Residuals } from './residual';
import type { ModdleElement } from './xml';

const BPMN = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"';
const XSI = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const CAMUNDA = 'xmlns:camunda="http://camunda.org/schema/1.0/bpmn"';
const ZEEBE = 'xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"';
const FOO = 'xmlns:foo="urn:foo"';

const wrap = (namespaces: string, roots: string, body: string, attrs = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${BPMN} ${XSI} ${namespaces} id="Defs_1" targetNamespace="http://bpmn.io/schema/bpmn" ${attrs}>
${roots}
  <bpmn:process id="Process_1">${body}</bpmn:process>
</bpmn:definitions>`;

interface Loaded {
  residual: Residuals;
  root: ModdleElement;
  byId: (id: string) => ModdleElement;
}

async function load(xml: string): Promise<Loaded> {
  const moddle = createModdle(detectTarget(xml));
  const { rootElement } = await moddle.fromXML(xml);
  const residual = await createResiduals(moddle, rootElement);
  const all = new Map<string, ModdleElement>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object' && typeof (value as ModdleElement).$type === 'string') {
      const element = value as ModdleElement;
      if (element.id) all.set(element.id, element);
      for (const key of Object.keys(element)) if (!key.startsWith('$')) walk(element[key]);
    }
  };
  walk(rootElement);
  return {
    residual,
    root: rootElement,
    byId: (id) => {
      const found = all.get(id);
      if (!found) throw new Error(`no element ${id}`);
      return found;
    },
  };
}

describe('residual walker', () => {
  it('is undefined for an element with nothing beyond what RichGraph owns', async () => {
    const { residual, byId } = await load(
      wrap('', '', '<bpmn:startEvent id="S" name="Go" /><bpmn:task id="T" name="Do" /><bpmn:sequenceFlow id="F" sourceRef="S" targetRef="T" />'),
    );
    for (const id of ['S', 'T', 'F', 'Process_1']) expect(residual.of(byId(id))).toBeUndefined();
  });

  it('keeps attributes of a foreign namespace', async () => {
    const { residual, byId } = await load(
      wrap(FOO, '', '<bpmn:task id="T" foo:owner="ops" foo:level="3" />'),
    );
    expect(residual.of(byId('T'))).toEqual({ attrs: { 'foo:owner': 'ops', 'foo:level': '3' } });
  });

  it('types the target package: c7 props and extension elements', async () => {
    const { residual, byId } = await load(
      wrap(
        CAMUNDA,
        '',
        `<bpmn:serviceTask id="T" camunda:asyncBefore="true" camunda:class="a.B">
           <bpmn:extensionElements>
             <camunda:inputOutput><camunda:inputParameter name="a">1</camunda:inputParameter></camunda:inputOutput>
             <camunda:executionListener event="start" class="x.Y" />
           </bpmn:extensionElements>
         </bpmn:serviceTask>`,
      ),
    );
    expect(residual.of(byId('T'))).toEqual({
      props: { 'camunda:asyncBefore': true, 'camunda:class': 'a.B' },
      extensions: [
        {
          $type: 'camunda:InputOutput',
          inputParameters: [{ $type: 'camunda:InputParameter', name: 'a', value: '1' }],
        },
        { $type: 'camunda:ExecutionListener', event: 'start', class: 'x.Y' },
      ],
    });
  });

  it('types the target package: c8 extension elements', async () => {
    const { residual, byId } = await load(
      wrap(
        ZEEBE,
        '',
        `<bpmn:serviceTask id="T">
           <bpmn:extensionElements>
             <zeebe:taskDefinition type="pay" retries="3" />
             <zeebe:taskHeaders><zeebe:header key="k" value="v" /></zeebe:taskHeaders>
           </bpmn:extensionElements>
         </bpmn:serviceTask>`,
      ),
    );
    const ext = residual.of(byId('T'));
    expect(ext?.raw).toBeUndefined();
    expect(ext?.extensions).toEqual([
      { $type: 'zeebe:TaskDefinition', type: 'pay', retries: '3' },
      { $type: 'zeebe:TaskHeaders', values: [{ $type: 'zeebe:Header', key: 'k', value: 'v' }] },
    ]);
  });

  it('keeps a generic element as self-contained raw XML that parses back', async () => {
    const { residual, byId } = await load(
      wrap(
        FOO,
        '',
        `<bpmn:task id="T"><bpmn:extensionElements>
           <foo:thing a="1"><foo:in>t &amp; x</foo:in></foo:thing>
         </bpmn:extensionElements></bpmn:task>`,
      ),
    );
    const ext = residual.of(byId('T'));
    expect(ext?.extensions).toBeUndefined();
    expect(ext?.raw).toBe('<foo:thing xmlns:foo="urn:foo" a="1"><foo:in>t &amp; x</foo:in></foo:thing>');

    // The fragment wrapped in a document reads back to the same content.
    const again = await createModdle('none').fromXML(
      `<bpmn:definitions ${BPMN} id="D"><bpmn:process id="P"><bpmn:extensionElements>${ext?.raw}</bpmn:extensionElements></bpmn:process></bpmn:definitions>`,
    );
    const process = (again.rootElement.rootElements as ModdleElement[])[0];
    const values = (process.extensionElements as { values: ModdleElement[] }).values;
    expect(values).toHaveLength(1);
    expect(values[0].$type).toBe('foo:thing');
    expect(values[0].a).toBe('1');
  });

  it("keeps the other engine's elements and attributes as raw and attrs (c8 file with camunda content)", async () => {
    const { residual, byId } = await load(
      wrap(
        `${ZEEBE} ${CAMUNDA}`,
        '',
        `<bpmn:serviceTask id="T" camunda:asyncBefore="true">
           <bpmn:extensionElements>
             <zeebe:taskDefinition type="pay" />
             <camunda:inputOutput><camunda:inputParameter name="a">1</camunda:inputParameter></camunda:inputOutput>
           </bpmn:extensionElements>
         </bpmn:serviceTask>`,
        'xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Cloud"',
      ),
    );
    const ext = residual.of(byId('T'));
    expect(ext?.attrs).toEqual({ 'camunda:asyncBefore': 'true' });
    expect(ext?.extensions).toEqual([{ $type: 'zeebe:TaskDefinition', type: 'pay' }]);
    expect(ext?.raw).toContain('<camunda:inputOutput');
    expect(ext?.raw).toContain('xmlns:camunda="http://camunda.org/schema/1.0/bpmn"');
  });

  it('writes a reference to another element as $ref', async () => {
    const { residual, byId } = await load(
      wrap(
        '',
        '<bpmn:message id="Message_1" name="m" /><bpmn:interface id="I_1" name="i"><bpmn:operation id="Op_1" name="o" /></bpmn:interface>',
        `<bpmn:sendTask id="R" messageRef="Message_1" operationRef="Op_1" />
         <bpmn:intermediateThrowEvent id="C"><bpmn:messageEventDefinition messageRef="Message_1" operationRef="Op_1" /></bpmn:intermediateThrowEvent>`,
      ),
    );
    // `messageRef` is a field of RichGraph (`ref`); the reference it does not own is kept.
    expect(residual.of(byId('R'))).toEqual({ props: { operationRef: { $ref: 'Op_1' } } });
    expect(residual.of(byId('C'))).toEqual({
      nested: { 'eventDefinitions[0]': { props: { operationRef: { $ref: 'Op_1' } } } },
    });
  });

  it('leaves documentation to the description unless told to keep it', async () => {
    const { residual, byId } = await load(
      wrap('', '', '<bpmn:task id="T"><bpmn:documentation>Pays the invoice</bpmn:documentation></bpmn:task>'),
    );
    expect(residual.of(byId('T'))).toBeUndefined();
    expect(residual.of(byId('T'), undefined, ['documentation'])).toEqual({
      props: { documentation: [{ $type: 'bpmn:Documentation', text: 'Pays the invoice' }] },
    });
  });

  it('keeps the residual of children RichGraph owns under nested', async () => {
    const { residual, byId } = await load(
      wrap(
        `${FOO} ${CAMUNDA}`,
        '<bpmn:error id="Error_1" errorCode="E1" />',
        `<bpmn:boundaryEvent id="B" attachedToRef="T">
           <bpmn:errorEventDefinition id="ED" errorRef="Error_1" foo:k="v" camunda:errorCodeVariable="code" />
         </bpmn:boundaryEvent>
         <bpmn:userTask id="T">
           <bpmn:multiInstanceLoopCharacteristics isSequential="true" foo:l="1" camunda:collection="items">
             <bpmn:loopCardinality xsi:type="bpmn:tFormalExpression" language="js">3</bpmn:loopCardinality>
           </bpmn:multiInstanceLoopCharacteristics>
         </bpmn:userTask>
         <bpmn:intermediateCatchEvent id="C">
           <bpmn:timerEventDefinition><bpmn:timeDuration xsi:type="bpmn:tFormalExpression" language="x">P1D</bpmn:timeDuration></bpmn:timerEventDefinition>
         </bpmn:intermediateCatchEvent>
         <bpmn:sequenceFlow id="F" sourceRef="B" targetRef="C">
           <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" language="juel">\${a}</bpmn:conditionExpression>
         </bpmn:sequenceFlow>`,
      ),
    );
    expect(residual.of(byId('B'))).toEqual({
      nested: {
        'eventDefinitions[0]': {
          attrs: { 'foo:k': 'v' },
          props: { 'camunda:errorCodeVariable': 'code' },
        },
      },
    });
    expect(residual.of(byId('T'))).toEqual({
      nested: {
        loopCharacteristics: { attrs: { 'foo:l': '1' }, props: { 'camunda:collection': 'items' } },
        'loopCharacteristics.loopCardinality': { props: { language: 'js' } },
      },
    });
    expect(residual.of(byId('C'))).toEqual({ nested: { timer: { props: { language: 'x' } } } });
    expect(residual.of(byId('F'))).toEqual({
      nested: { conditionExpression: { props: { language: 'juel' } } },
    });
  });

  it('never overlaps what RichGraph owns', async () => {
    const { residual, byId } = await load(
      wrap(
        `${FOO} ${CAMUNDA}`,
        '<bpmn:message id="Message_1" name="m" />',
        `<bpmn:startEvent id="S" name="Go" camunda:asyncBefore="true" foo:x="1">
           <bpmn:documentation>d</bpmn:documentation>
           <bpmn:messageEventDefinition id="MED" messageRef="Message_1" />
         </bpmn:startEvent>
         <bpmn:userTask id="T" name="Do" default="F" camunda:assignee="a" completionQuantity="2">
           <bpmn:standardLoopCharacteristics testBefore="true" loopMaximum="5" />
         </bpmn:userTask>
         <bpmn:exclusiveGateway id="G" name="Choose" default="F" />
         <bpmn:callActivity id="CA" calledElement="Other" />
         <bpmn:subProcess id="SP" triggeredByEvent="true" camunda:asyncAfter="true" />
         <bpmn:sequenceFlow id="F" name="yes" sourceRef="S" targetRef="T"><bpmn:conditionExpression>x</bpmn:conditionExpression></bpmn:sequenceFlow>`,
      ),
    );
    const checked: string[] = [];
    for (const id of ['S', 'T', 'G', 'CA', 'SP', 'F', 'Process_1']) {
      const element = byId(id);
      const owned = OWNED[element.$type] ?? [];
      const ext = residual.of(element);
      const keys = [...Object.keys(ext?.props ?? {}), ...Object.keys(ext?.attrs ?? {})];
      expect(keys.filter((key) => owned.includes(key))).toEqual([]);
      checked.push(id);
    }
    // `completionQuantity` on an activity is not owned: it is kept, `default` is a field of RichGraph.
    expect(residual.of(byId('T'))?.props).toEqual({ 'camunda:assignee': 'a', completionQuantity: 2 });
    expect(checked).toHaveLength(7);
  });

  it('drops the exporter default isExecutable=false but keeps true', async () => {
    const off = await load(wrap('', '', '').replace('<bpmn:process id="Process_1">', '<bpmn:process id="Process_1" isExecutable="false">'));
    expect(off.residual.of(off.byId('Process_1'))).toBeUndefined();
    const on = await load(wrap('', '', '').replace('<bpmn:process id="Process_1">', '<bpmn:process id="Process_1" isExecutable="true">'));
    expect(on.residual.of(on.byId('Process_1'))).toEqual({ props: { isExecutable: true } });
  });
});

describe('residual walker: document level', () => {
  it('returns the roots the exporter does not regenerate as moddle-JSON', async () => {
    const { residual, root } = await load(
      wrap(
        `${ZEEBE}`,
        `<bpmn:message id="Message_1" name="Order"><bpmn:extensionElements><zeebe:subscription correlationKey="=orderId" /></bpmn:extensionElements></bpmn:message>
         <bpmn:signal id="Signal_1" name="Go" />
         <bpmn:error id="Error_1" name="Fail" errorCode="E1" />
         <bpmn:escalation id="Esc_1" name="Up" escalationCode="U1" />
         <bpmn:itemDefinition id="Item_1" itemKind="Information" />
         <bpmn:category id="Category_1"><bpmn:categoryValue id="CV_1" value="G" /></bpmn:category>
         <bpmn:dataStore id="DataStore_1" name="Db" />`,
        '',
      ),
    );
    const definitions = residual.definitions(root.rootElements as ModdleElement[], () => undefined);
    // Messages, signals, errors and escalations are RichGraph fields (`messages` ...), not definitions.
    expect(definitions?.roots?.map((entry) => entry.$type)).toEqual(['bpmn:ItemDefinition']);
    expect(residual.of((root.rootElements as ModdleElement[]).find((element) => element.$type === 'bpmn:Message')!)).toEqual({
      extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }],
    });
  });

  it('keeps a root as moddle-JSON, reporting foreign content inside it', async () => {
    const { residual, root } = await load(
      wrap(
        FOO,
        '<bpmn:itemDefinition id="Item_1"><bpmn:extensionElements><foo:z a="1" /></bpmn:extensionElements></bpmn:itemDefinition>',
        '',
      ),
    );
    const reported: string[] = [];
    const definitions = residual.definitions(root.rootElements as ModdleElement[], (m) => reported.push(m));
    expect(definitions?.raw).toBeUndefined();
    expect(definitions?.roots?.[0]).toMatchObject({ $type: 'bpmn:ItemDefinition', id: 'Item_1' });
    expect(reported).toEqual(['bpmn:ItemDefinition Item_1 skipped: foreign content <foo:z> is not preserved']);
  });

  it('is undefined without extra roots, and docAttrs skips the standard declarations', async () => {
    const { residual, root } = await load(wrap('', '', ''));
    expect(residual.definitions(root.rootElements as ModdleElement[], () => undefined)).toBeUndefined();
    expect(residual.docAttrs(root)).toBeUndefined();
  });

  it('reads namespaces, exporter and execution platform from bpmn:definitions', async () => {
    const { residual, root } = await load(
      wrap(
        `${ZEEBE} xmlns:modeler="http://camunda.org/schema/modeler/1.0"`,
        '',
        '',
        'exporter="Camunda Modeler" exporterVersion="5.23.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.6.0"',
      ),
    );
    expect(residual.docAttrs(root)).toEqual({
      namespaces: {
        zeebe: 'http://camunda.org/schema/zeebe/1.0',
        modeler: 'http://camunda.org/schema/modeler/1.0',
      },
      attrs: {
        'modeler:executionPlatform': 'Camunda Cloud',
        'modeler:executionPlatformVersion': '8.6.0',
        exporter: 'Camunda Modeler',
        exporterVersion: '5.23.0',
      },
    });
  });
});

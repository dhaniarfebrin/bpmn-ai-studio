// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { autoLayoutXml } from './autoLayout';
import { decorate } from './bpmnDecorate';
import { createModdle, type ExecutionTarget } from './bpmnModdle';
import type { Ext } from './extFormat';
import { graphToXml } from './graphToXml';
import { normalizeRichGraph } from './richGraphNormalize';
import { RichGraph } from './richGraphSchema';
import { richGraphToRenderGraph } from './richGraphToRender';

const now = '2026-01-01T00:00:00.000Z';
const CAMUNDA = 'http://camunda.org/schema/1.0/bpmn';
const ZEEBE = 'http://camunda.org/schema/zeebe/1.0';
const MODELER = 'http://camunda.org/schema/modeler/1.0';

type Raw = Record<string, unknown>;
const makeGraph = (parts: Raw): RichGraph =>
  RichGraph.parse({
    version: 1,
    description: 'decorate',
    meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
    process: { id: 'P', name: 'P', kind: 'process' },
    ...parts,
  });

const render = (graph: RichGraph) => graphToXml(richGraphToRenderGraph(normalizeRichGraph(graph).graph));

type Found = Raw & { $type: string; get(name: string): unknown };
async function reparse(xml: string, target: ExecutionTarget) {
  const { rootElement, warnings } = (await createModdle(target).fromXML(xml)) as unknown as {
    rootElement: Found;
    warnings: unknown[];
  };
  const byId = new Map<string, Found>();
  const seen = new Set<unknown>();
  const walk = (value: unknown) => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) return value.forEach(walk);
    const element = value as Found;
    if (typeof element.id === 'string' && !byId.has(element.id)) byId.set(element.id, element);
    for (const [key, child] of Object.entries(element)) if (!key.startsWith('$')) walk(child);
  };
  walk(rootElement);
  return { defs: rootElement, warnings, byId };
}
const values = (element: Found): Found[] =>
  ((element.get('extensionElements') as Found | undefined)?.get('values') as Found[] | undefined) ?? [];
const attrs = (element: Found) => (element as unknown as { $attrs: Raw }).$attrs;
const diOf = (xml: string) => /<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/.exec(xml)?.[0];

const c7Ext = (extra: Ext = {}): Ext => ({
  attrs: { 'camunda:asyncBefore': 'true', 'camunda:assignee': 'demo', 'x:note': 'kept' },
  extensions: [
    {
      $type: 'camunda:Properties',
      values: [{ $type: 'camunda:Property', name: 'k', value: 'v' }],
    },
    { $type: 'camunda:ExecutionListener', event: 'start', expression: '${go}' },
  ],
  raw: '<foo:meta xmlns:foo="urn:foo" a="1"><foo:item>1</foo:item></foo:meta>',
  props: { documentation: [{ $type: 'bpmn:Documentation', text: 'explained' }] },
  ...extra,
});

const c7Graph = () =>
  makeGraph({
    elements: [
      { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
      { id: 'review', type: 'bpmn:UserTask', name: 'Review', ext: c7Ext() },
      {
        id: 'wait',
        type: 'bpmn:IntermediateCatchEvent',
        name: 'Wait',
        eventDefinition: 'timer',
        timer: { type: 'duration', value: 'PT1H' },
        ext: { nested: { timer: { attrs: { 'x:note': 'timer' } } } },
      },
      {
        id: 'fail',
        type: 'bpmn:EndEvent',
        name: 'Failed',
        eventDefinition: 'error',
        ext: {
          nested: { 'eventDefinitions[0]': { props: { errorRef: { $ref: 'Error_1' } } } },
        },
      },
      { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
    ],
    flows: [
      { id: 'f1', from: 'start', to: 'review' },
      {
        id: 'f2',
        from: 'review',
        to: 'wait',
        ext: { attrs: { 'x:note': 'flow' } },
      },
      { id: 'f3', from: 'wait', to: 'end' },
    ],
    definitions: {
      roots: [{ $type: 'bpmn:Error', id: 'Error_1', name: 'Boom', errorCode: '500' }],
    },
    docAttrs: {
      namespaces: { camunda: CAMUNDA, modeler: MODELER, x: 'urn:x', foo: 'urn:foo' },
      attrs: {
        exporter: 'Camunda Modeler',
        exporterVersion: '5.0.0',
        'modeler:executionPlatform': 'Camunda Platform',
        'modeler:executionPlatformVersion': '7.20.0',
      },
    },
    target: 'c7',
  });

describe('decorate', () => {
  it('returns the same string for a graph without ext slots', async () => {
    const graph = makeGraph({
      elements: [
        { id: 'a', type: 'bpmn:StartEvent', name: 'A' },
        { id: 'b', type: 'bpmn:EndEvent', name: 'B' },
      ],
      flows: [{ id: 'f', from: 'a', to: 'b' }],
      target: 'c8',
    });
    const xml = render(graph);
    const result = await decorate(xml, graph);
    expect(result.xml).toBe(xml);
    expect(result.lossy).toEqual([]);
  });

  it('treats empty slots as absent', async () => {
    const graph = makeGraph({
      elements: [{ id: 'a', type: 'bpmn:StartEvent', name: 'A', ext: { attrs: {}, nested: { timer: {} } } }],
      flows: [],
      definitions: { roots: [], raw: [] },
      docAttrs: { namespaces: {}, attrs: {} },
    });
    const xml = render(graph);
    expect((await decorate(xml, graph)).xml).toBe(xml);
  });

  it('writes Camunda 7 ext back and reads it as typed data without warnings', async () => {
    const graph = c7Graph();
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(lossy).toEqual([]);

    const { defs, warnings, byId } = await reparse(xml, 'c7');
    expect(warnings).toEqual([]);
    expect(defs.get('exporter')).toBe('Camunda Modeler');
    expect(attrs(defs)['modeler:executionPlatform']).toBe('Camunda Platform');
    expect(attrs(defs)['modeler:executionPlatformVersion']).toBe('7.20.0');

    const review = byId.get('review')!;
    expect(review.get('asyncBefore')).toBe(true);
    expect(review.get('assignee')).toBe('demo');
    expect(attrs(review)['x:note']).toBe('kept');
    expect((review.get('documentation') as Found[])[0].get('text')).toBe('explained');
    const typed = values(review);
    expect(typed.map((value) => value.$type)).toEqual([
      'camunda:Properties',
      'camunda:ExecutionListener',
      'foo:meta',
    ]);
    expect(((typed[0].get('values') as Found[])[0]).get('value')).toBe('v');
    expect(typed[1].get('expression')).toBe('${go}');
    expect(typed[2].a).toBe('1');

    expect(attrs(byId.get('f2')!)['x:note']).toBe('flow');
    const timer = (byId.get('wait')!.get('eventDefinitions') as Found[])[0];
    expect(timer.$type).toBe('bpmn:TimerEventDefinition');
    expect(attrs(timer)['x:note']).toBe('timer');
    expect(timer.get('timeDuration')).toBeDefined();

    const error = byId.get('Error_1')!;
    expect(error.$type).toBe('bpmn:Error');
    const errorDefinition = (byId.get('fail')!.get('eventDefinitions') as Found[])[0];
    expect(errorDefinition.get('errorRef')).toBe(error);
  });

  it('decorates the normalized graph the app renders from', async () => {
    const graph = c7Graph();
    const { graph: normalized } = normalizeRichGraph(graph);
    const { xml } = await decorate(render(graph), normalized);
    expect(xml).toBe((await decorate(render(graph), graph)).xml);
    expect(xml).toContain('camunda:asyncBefore="true"');
  });

  it('writes Camunda 8 ext back: typed extensions, a typed root, nested loop and condition', async () => {
    const graph = makeGraph({
      elements: [
        { id: 'start', type: 'bpmn:StartEvent', name: 'Start' },
        {
          id: 'pay',
          type: 'bpmn:ServiceTask',
          name: 'Pay',
          loop: { type: 'parallel', cardinality: '3' },
          ext: {
            extensions: [
              { $type: 'zeebe:TaskDefinition', type: 'pay', retries: '3' },
              {
                $type: 'zeebe:IoMapping',
                inputParameters: [{ $type: 'zeebe:Input', source: '=amount', target: 'amt' }],
              },
            ],
            nested: {
              loopCharacteristics: {
                extensions: [
                  { $type: 'zeebe:LoopCharacteristics', inputCollection: '=items', inputElement: 'item' },
                ],
              },
            },
          },
        },
        { id: 'gate', type: 'bpmn:ExclusiveGateway', name: 'Ok?' },
        { id: 'end', type: 'bpmn:EndEvent', name: 'End' },
        { id: 'again', type: 'bpmn:EndEvent', name: 'Again' },
      ],
      flows: [
        { id: 'f1', from: 'start', to: 'pay' },
        { id: 'f2', from: 'pay', to: 'gate' },
        {
          id: 'f3',
          from: 'gate',
          to: 'end',
          condition: '=ok',
          ext: { nested: { conditionExpression: { attrs: { 'x:note': 'cond' } } } },
        },
        { id: 'f4', from: 'gate', to: 'again', default: true },
      ],
      definitions: {
        roots: [
          {
            $type: 'bpmn:Message',
            id: 'Message_1',
            name: 'Paid',
            extensionElements: {
              $type: 'bpmn:ExtensionElements',
              values: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }],
            },
          },
        ],
      },
      docAttrs: {
        namespaces: { zeebe: ZEEBE, modeler: MODELER, x: 'urn:x' },
        attrs: {
          'modeler:executionPlatform': 'Camunda Cloud',
          'modeler:executionPlatformVersion': '8.6.0',
        },
      },
      target: 'c8',
    });
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(lossy).toEqual([]);

    const { defs, warnings, byId } = await reparse(xml, 'c8');
    expect(warnings).toEqual([]);
    expect(attrs(defs)['modeler:executionPlatform']).toBe('Camunda Cloud');
    const pay = byId.get('pay')!;
    const [definition, mapping] = values(pay);
    expect(definition.$type).toBe('zeebe:TaskDefinition');
    expect(definition.get('type')).toBe('pay');
    expect(definition.get('retries')).toBe('3');
    expect(mapping.$type).toBe('zeebe:IoMapping');
    expect(((mapping.get('inputParameters') as Found[])[0]).get('target')).toBe('amt');
    const loop = pay.get('loopCharacteristics') as Found;
    expect(loop.get('isSequential')).toBe(false);
    expect(values(loop)[0].get('inputCollection')).toBe('=items');
    const condition = byId.get('f3')!.get('conditionExpression') as Found;
    expect(condition.get('body')).toBe('=ok');
    expect(attrs(condition)['x:note']).toBe('cond');
    expect(values(byId.get('Message_1')!)[0].get('correlationKey')).toBe('=orderId');
  });

  it('writes ext of pools, processes, lanes and message flows, and resolves refs to pool ids', async () => {
    const graph = makeGraph({
      process: { id: 'P', name: 'P', kind: 'collaboration' },
      collaborationExt: { attrs: { 'x:note': 'collab' } },
      pools: [
        {
          id: 'Pool_A',
          name: 'Customer',
          processId: 'Process_A',
          ext: { attrs: { 'x:note': 'participant' } },
          processExt: {
            props: { isExecutable: true },
            extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', name: 'k', value: 'a' }] }],
          },
        },
        { id: 'Pool_B', name: 'Shop', processId: 'Process_B', processExt: { attrs: { 'camunda:historyTimeToLive': '180' } } },
      ],
      lanes: [
        { id: 'LaneA', name: 'A', order: 0, poolId: 'Pool_A', ext: { attrs: { 'x:note': 'lane' } } },
        { id: 'LaneB', name: 'B', order: 0, poolId: 'Pool_B' },
      ],
      elements: [
        { id: 'a1', type: 'bpmn:StartEvent', name: 'A1', laneId: 'LaneA' },
        { id: 'a2', type: 'bpmn:EndEvent', name: 'A2', laneId: 'LaneA' },
        {
          id: 'b1',
          type: 'bpmn:StartEvent',
          name: 'B1',
          laneId: 'LaneB',
          ext: { props: { documentation: [{ $type: 'bpmn:Documentation', text: 'refers' }] } },
        },
        { id: 'b2', type: 'bpmn:EndEvent', name: 'B2', laneId: 'LaneB' },
      ],
      flows: [
        { id: 'fa', from: 'a1', to: 'a2' },
        { id: 'fb', from: 'b1', to: 'b2' },
        { id: 'm1', from: 'a1', to: 'b1', kind: 'message', ext: { attrs: { 'x:note': 'message' } } },
      ],
      docAttrs: { namespaces: { camunda: CAMUNDA, x: 'urn:x' } },
      target: 'c7',
    });
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(lossy).toEqual([]);

    const { warnings, byId, defs } = await reparse(xml, 'c7');
    expect(warnings).toEqual([]);
    const collaboration = (defs.get('rootElements') as Found[]).find((r) => r.$type === 'bpmn:Collaboration')!;
    expect(attrs(collaboration)['x:note']).toBe('collab');
    // The renderer keeps the ids of the graph: participant = pool id, process = processId.
    expect(attrs(byId.get('Pool_A')!)['x:note']).toBe('participant');
    expect(byId.get('Pool_A')!.get('processRef')).toBe(byId.get('Process_A'));
    const processA = byId.get('Process_A')!;
    expect(processA.get('isExecutable')).toBe(true);
    expect(values(processA)[0].$type).toBe('camunda:Properties');
    expect(byId.get('Process_B')!.get('historyTimeToLive')).toBe('180');
    expect(attrs(byId.get('LaneA')!)['x:note']).toBe('lane');
    expect(attrs(byId.get('m1')!)['x:note']).toBe('message');
  });

  it('resolves refs to ids the renderer rewrote', async () => {
    const graph = makeGraph({
      pools: [{ id: 'Pool_A', name: 'A', processId: 'Process_Orig' }, { id: 'Pool_B', name: 'B' }],
      lanes: [{ id: 'LaneA', name: 'A', order: 0, poolId: 'Pool_A' }],
      elements: [
        { id: 'a1', type: 'bpmn:StartEvent', name: 'A1', laneId: 'LaneA' },
        {
          id: 'a2',
          type: 'bpmn:EndEvent',
          name: 'A2',
          laneId: 'LaneA',
          ext: { props: { documentation: [{ $type: 'bpmn:Documentation', text: 'x' }] } },
        },
      ],
      flows: [{ id: 'fa', from: 'a1', to: 'a2' }],
      definitions: {
        roots: [{ $type: 'bpmn:Message', id: 'Msg', name: 'm' }],
      },
    });
    graph.pools![0].ext = {
      props: { participantMultiplicity: { $type: 'bpmn:ParticipantMultiplicity', minimum: 1, maximum: 3 } },
    };
    graph.elements[0].ext = {
      props: {
        eventDefinitions: [{ $type: 'bpmn:MessageEventDefinition', id: 'MED', messageRef: { $ref: 'Msg' } }],
      },
    };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(lossy).toEqual([]);
    const { warnings, byId } = await reparse(xml, 'none');
    expect(warnings).toEqual([]);
    expect((byId.get('Pool_A')!.get('participantMultiplicity') as Found).get('maximum')).toBe(3);
    expect(byId.get('MED')!.get('messageRef')).toBe(byId.get('Msg'));
  });

  it('follows a pool or process id the renderer had to write under another name', async () => {
    // `Msg` is a root element: the pool cannot take its id, and the participant is written as `Msg_2`.
    const graph = makeGraph({
      pools: [{ id: 'Msg', name: 'A', processId: 'Process_Orig' }, { id: 'Pool_B', name: 'B' }],
      lanes: [
        { id: 'LaneA', name: 'A', order: 0, poolId: 'Msg' },
        { id: 'LaneB', name: 'B', order: 0, poolId: 'Pool_B' },
      ],
      elements: [
        { id: 'a1', type: 'bpmn:StartEvent', name: 'A1', laneId: 'LaneA' },
        { id: 'a2', type: 'bpmn:EndEvent', name: 'A2', laneId: 'LaneA' },
      ],
      flows: [{ id: 'fa', from: 'a1', to: 'a2' }],
      definitions: { roots: [{ $type: 'bpmn:Message', id: 'Msg', name: 'm' }] },
      docAttrs: { namespaces: { x: 'urn:x' } },
    });
    graph.pools![0].ext = { attrs: { 'x:note': 'moved' } };
    graph.elements[0].ext = {
      props: { eventDefinitions: [{ $type: 'bpmn:MessageEventDefinition', id: 'MED', messageRef: { $ref: 'Msg' } }] },
    };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(lossy).toEqual(['pool Msg: id is already used by another element, participant written as "Msg_2"']);
    const { byId } = await reparse(xml, 'none');
    expect(byId.get('Msg_2')!.$type).toBe('bpmn:Participant');
    expect(attrs(byId.get('Msg_2')!)['x:note']).toBe('moved');
    // The ref names the message, which is where the root `Msg` is.
    expect(byId.get('MED')!.get('messageRef')).toBe(byId.get('Msg'));
  });

  it('keeps foreign root-level XML and reports what it cannot write, without failing the render', async () => {
    const graph = makeGraph({
      elements: [
        {
          id: 'a',
          type: 'bpmn:StartEvent',
          name: 'A',
          ext: {
            attrs: { 'x:ok': '1' },
            props: { documentation: [{ $type: 'bpmn:Documentation', text: 'still here' }] },
            extensions: [{ $type: 'zeebe:TaskDefinition', type: 'wrong target' }],
          },
        },
        { id: 'b', type: 'bpmn:EndEvent', name: 'B', ext: { props: { eventDefinitions: [{ $type: 'bpmn:ErrorEventDefinition', errorRef: { $ref: 'Missing' } }] } } },
      ],
      flows: [{ id: 'f', from: 'a', to: 'b' }],
      definitions: { raw: ['<foo:root xmlns:foo="urn:foo" q="1"/>'] },
      docAttrs: { namespaces: { x: 'urn:x' } },
      target: 'c7',
    });
    // The schema refuses malformed XML, so a graph that holds some did not come through it.
    graph.flows[0].ext = { raw: '<broken' };
    graph.definitions!.raw!.push('<oops');
    const base = render(graph);
    const withGhost: RichGraph = {
      ...graph,
      elements: [
        ...graph.elements,
        { id: 'ghost', type: 'bpmn:Task', name: 'Ghost', ext: { attrs: { 'x:a': '1' } } },
      ],
    };
    const { xml, lossy } = await decorate(base, withGhost);

    expect(xml).toContain('<foo:root');
    expect(xml).toContain('xmlns:x="urn:x"');
    expect(xml).toContain('x:ok="1"');
    expect(xml).toContain('still here');
    const report = lossy.join('\n');
    expect(report).toMatch(/element a: extension elements not written/);
    expect(report).toMatch(/element b: reference to "Missing" not found/);
    expect(report).toMatch(/flow f: extension elements not written/);
    expect(report).toMatch(/definitions\.raw\[1\] not written/);
    expect(report).toMatch(/element ghost: not in the rendered XML/);
    // A foreign root is not valid BPMN, so moddle reports it and nothing else.
    const { warnings } = await reparse(xml, 'c7');
    expect(warnings).toHaveLength(1);
    expect(String((warnings[0] as { message: string }).message)).toContain('<foo:root>');
  });
});

// A graph that did not come through the schema (a bug elsewhere, an old save) must still not break the XML.
describe('decorate refuses what would leave its element or break the XML (T4, T5)', () => {
  const base = () =>
    makeGraph({
      elements: [
        { id: 'a', type: 'bpmn:StartEvent', name: 'A' },
        { id: 'b', type: 'bpmn:EndEvent', name: 'B' },
      ],
      flows: [{ id: 'f', from: 'a', to: 'b' }],
    });

  it.each([
    '<bpmn:message id="M1"/></bpmn:definitions><evil/><bpmn:definitions>',
    '<bpmn:definitions id="Inner"/>',
    '<!DOCTYPE d [<!ENTITY x "y">]><foo:r xmlns:foo="urn:foo"/>',
    '<foo:r xmlns:foo="urn:foo">&xxe;</foo:r>',
  ])('does not splice definitions.raw %j', async (raw) => {
    const graph = base();
    graph.definitions = { raw: ['<foo:ok xmlns:foo="urn:foo"/>', raw] };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(xml).toContain('<foo:ok');
    expect(xml).not.toContain('<evil');
    expect(xml).not.toContain('DOCTYPE');
    expect(xml).not.toContain('Inner');
    expect(xml.match(/<\/bpmn:definitions>/g)).toHaveLength(1);
    expect(lossy.join('\n')).toMatch(/definitions\.raw\[1\] not written/);
    expect((await reparse(xml, 'none')).byId.has('a')).toBe(true);
  });

  it('does not let ext.raw close extensionElements', async () => {
    const graph = base();
    graph.elements[0].ext = { raw: '</bpmn:extensionElements><bpmn:task id="Injected"/><bpmn:extensionElements>' };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(xml).not.toContain('Injected');
    expect(lossy.join('\n')).toMatch(/element a: extension elements not written/);
  });

  it('writes no attribute whose name is not an XML name', async () => {
    const graph = base();
    graph.elements[0].ext = { attrs: { 'a><evil/': 'v', 'x:ok': '1' } };
    graph.flows[0].ext = { props: { 'a"><evil/': 'v' } };
    graph.docAttrs = { namespaces: { x: 'urn:x' } };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(xml).not.toContain('evil');
    expect(xml).toContain('x:ok="1"');
    expect(lossy.join('\n')).toMatch(/element a: attribute a><evil\/ not written/);
    const { warnings } = await reparse(xml, 'none');
    expect(warnings).toEqual([]);
  });

  it('writes no $attrs key that is not an XML name inside a typed extension', async () => {
    const graph = base();
    graph.elements[0].ext = {
      extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', name: 'k', $attrs: { 'x"><evil a="': '1' } }] }],
    };
    graph.target = 'c7';
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(xml).not.toContain('evil');
    expect(lossy.join('\n')).toMatch(/element a: extension elements not written/);
  });

  it('declares no namespace whose prefix is not an XML name, and escapes URIs', async () => {
    const graph = base();
    graph.docAttrs = { namespaces: { 'x="1" foo': 'urn:evil', ok: 'urn:a&b<c' } };
    graph.elements[0].ext = { raw: '<ok:n/>' };
    const { xml, lossy } = await decorate(render(graph), graph);
    expect(xml).not.toContain('foo=');
    expect(xml).toContain('xmlns:ok="urn:a&amp;b&lt;c"');
    expect(lossy.join('\n')).toMatch(/namespace prefix "x="1" foo" not written/);
    expect((await reparse(xml, 'none')).warnings).toEqual([]);
  });
});

describe('decorate and layout', () => {
  it('survives auto-layout with the same DI as the plain render', async () => {
    const graph = c7Graph();
    const base = render(graph);
    const decorated = (await decorate(base, graph)).xml;
    expect(decorated).not.toBe(base);

    const plainLayout = await autoLayoutXml(base);
    const decoratedLayout = await autoLayoutXml(decorated);
    expect(plainLayout.ok && decoratedLayout.ok).toBe(true);
    if (!plainLayout.ok || !decoratedLayout.ok) return;
    expect(diOf(decoratedLayout.xml)).toBeDefined();
    expect(diOf(decoratedLayout.xml)).toBe(diOf(plainLayout.xml));

    const { warnings, byId, defs } = await reparse(decoratedLayout.xml, 'c7');
    expect(warnings).toEqual([]);
    const review = byId.get('review')!;
    expect(review.get('asyncBefore')).toBe(true);
    expect(attrs(review)['x:note']).toBe('kept');
    expect(values(review).map((value) => value.$type)).toEqual([
      'camunda:Properties',
      'camunda:ExecutionListener',
      'foo:meta',
    ]);
    expect(attrs(defs)['modeler:executionPlatform']).toBe('Camunda Platform');
    const errorDefinition = (byId.get('fail')!.get('eventDefinitions') as Found[])[0];
    expect(errorDefinition.get('errorRef')).toBe(byId.get('Error_1'));
    const timer = (byId.get('wait')!.get('eventDefinitions') as Found[])[0];
    expect(attrs(timer)['x:note']).toBe('timer');
  });

  it('survives auto-layout of a collaboration with the same DI', async () => {
    const graph = makeGraph({
      process: { id: 'P', name: 'P', kind: 'collaboration' },
      pools: [
        { id: 'Pool_A', name: 'Customer', processExt: { props: { isExecutable: true } } },
        { id: 'Pool_B', name: 'Shop' },
      ],
      lanes: [
        { id: 'LaneA', name: 'A', order: 0, poolId: 'Pool_A' },
        { id: 'LaneB', name: 'B', order: 0, poolId: 'Pool_B' },
      ],
      elements: [
        { id: 'a1', type: 'bpmn:StartEvent', name: 'A1', laneId: 'LaneA' },
        { id: 'a2', type: 'bpmn:UserTask', name: 'A2', laneId: 'LaneA', ext: c7Ext() },
        { id: 'a3', type: 'bpmn:EndEvent', name: 'A3', laneId: 'LaneA' },
        { id: 'b1', type: 'bpmn:StartEvent', name: 'B1', laneId: 'LaneB' },
        { id: 'b2', type: 'bpmn:EndEvent', name: 'B2', laneId: 'LaneB' },
      ],
      flows: [
        { id: 'fa1', from: 'a1', to: 'a2' },
        { id: 'fa2', from: 'a2', to: 'a3' },
        { id: 'fb', from: 'b1', to: 'b2' },
        { id: 'm1', from: 'a2', to: 'b1', kind: 'message' },
      ],
      docAttrs: { namespaces: { camunda: CAMUNDA, x: 'urn:x', foo: 'urn:foo' } },
      target: 'c7',
    });
    const base = render(graph);
    const decorated = (await decorate(base, graph)).xml;
    const plainLayout = await autoLayoutXml(base);
    const decoratedLayout = await autoLayoutXml(decorated);
    expect(plainLayout.ok && decoratedLayout.ok).toBe(true);
    if (!plainLayout.ok || !decoratedLayout.ok) return;
    expect(diOf(decoratedLayout.xml)).toBe(diOf(plainLayout.xml));

    const { warnings, byId } = await reparse(decoratedLayout.xml, 'c7');
    expect(warnings).toEqual([]);
    // Pool_A has no process id yet: it gets one derived from its participant, not its position.
    expect(byId.get('Process_Pool_A')!.get('isExecutable')).toBe(true);
    expect(byId.get('Pool_A')!.get('processRef')).toBe(byId.get('Process_Pool_A'));
    expect(byId.get('a2')!.get('asyncBefore')).toBe(true);
    expect(values(byId.get('a2')!)).toHaveLength(3);
  });
});

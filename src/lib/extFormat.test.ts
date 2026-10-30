import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { Ext, OWNED, isOwned } from './extFormat';
import { RichGraph } from './richGraphSchema';
import { parseRichGraph } from './richGraphParse';
import { loadRichGraph, saveRichGraph } from './richGraphStorage';

const now = '2026-01-01T00:00:00.000Z';

const ext: Ext = {
  attrs: { 'camunda:asyncBefore': 'true' },
  props: { documentation: [{ $type: 'bpmn:Documentation', text: 'doc' }], messageRef: { $ref: 'Message_1' } },
  extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay', retries: '3' }],
  raw: '<foo:bar xmlns:foo="urn:foo" a="1"/>',
  nested: {
    'eventDefinitions[0]': { attrs: { 'x:y': 'z' } },
    loopCharacteristics: { props: { isSequential: true } },
  },
};

const extGraph = () => ({
  version: 1,
  description: 'Ext',
  meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
  process: { id: 'P', name: 'P', kind: 'collaboration', ext },
  pools: [{ id: 'Pool_1', name: 'A', processId: 'Process_A', processExt: ext, ext }],
  lanes: [{ id: 'L', name: 'L', order: 0, poolId: 'Pool_1', ext }],
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'Start', laneId: 'L', ext },
    { id: 'E', type: 'bpmn:EndEvent', name: 'End', laneId: 'L' },
  ],
  flows: [{ id: 'F', from: 'S', to: 'E', kind: 'sequence', ext }],
  definitions: { roots: [{ $type: 'bpmn:Message', id: 'Message_1', name: 'm' }], raw: ['<foo:bar xmlns:foo="urn:foo"/>'] },
  docAttrs: {
    namespaces: { camunda: 'http://camunda.org/schema/1.0/bpmn' },
    attrs: { 'modeler:executionPlatform': 'Camunda Platform' },
  },
  target: 'c7',
});

describe('ext schema', () => {
  it('keeps every slot through RichGraph.parse', () => {
    const input = extGraph();
    expect(RichGraph.parse(input)).toEqual(input);
  });

  it('keeps every slot through parseRichGraph', () => {
    const input = extGraph();
    expect(parseRichGraph(JSON.stringify(input))).toEqual(input);
  });

  it('keeps every slot through localStorage', () => {
    localStorage.clear();
    const input = RichGraph.parse(extGraph());
    expect(saveRichGraph(input)).toBe(true);
    expect(loadRichGraph()).toEqual(input);
  });

  it('accepts a graph saved before the slots existed and adds nothing to it', () => {
    const old = {
      version: 1,
      description: 'Old',
      meta: { createdAt: now, updatedAt: now, originalPrompt: 'x', editHistory: [] },
      process: { id: 'P', name: 'P', kind: 'process' },
      elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'Start' }],
      flows: [],
    };
    const parsed = RichGraph.parse(old);
    expect(parsed).toEqual(old);
    expect(parsed.target).toBeUndefined();
  });

  it('rejects an extension without $type and an unknown target', () => {
    expect(Ext.safeParse({ extensions: [{ type: 'pay' }] }).success).toBe(false);
    expect(RichGraph.safeParse({ ...extGraph(), target: 'c9' }).success).toBe(false);
  });
});

describe('OWNED', () => {
  it('answers per type and property', () => {
    expect(isOwned('bpmn:UserTask', 'name')).toBe(true);
    expect(isOwned('bpmn:UserTask', 'extensionElements')).toBe(false);
    expect(isOwned('bpmn:UserTask', 'documentation')).toBe(false);
    expect(isOwned('bpmn:ExclusiveGateway', 'default')).toBe(true);
    expect(isOwned('bpmn:Task', 'default')).toBe(false);
    expect(isOwned('bpmn:EventBasedGateway', 'default')).toBe(false);
    expect(isOwned('bpmn:Unknown', 'name')).toBe(false);
  });

  it('lists only properties that exist on the moddle type', async () => {
    const moddle = new BpmnModdle() as unknown as {
      getElementDescriptor: (type: unknown) => { properties: Array<{ name: string }> };
      getType: (name: string) => unknown;
    };
    for (const [type, props] of Object.entries(OWNED)) {
      const names = new Set(moddle.getElementDescriptor(moddle.getType(type)).properties.map((p) => p.name));
      const missing = (props ?? []).filter((prop) => !names.has(prop));
      expect({ type, missing }).toEqual({ type, missing: [] });
    }
  });
});

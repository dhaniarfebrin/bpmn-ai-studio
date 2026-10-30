import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import { Ext, OWNED, isOwned, xmlFragmentError } from './extFormat';
import { RichGraph } from './richGraphSchema';
import { parseRichGraph } from './richGraphParse';
import { migrateOwnedFields } from './migrateOwnedFields';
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
  collaborationExt: ext,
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

  it('drops every slot from a model reply instead of keeping it', () => {
    const parsed = parseRichGraph(JSON.stringify(extGraph()));
    expect(JSON.stringify(parsed)).not.toMatch(/"(ext|processExt|processId|collaborationExt|definitions|docAttrs|target)"/);
  });

  it('keeps every slot through localStorage', () => {
    localStorage.clear();
    // The graph holds a root and a documentation the way v0.4.0 kept them; a load moves those to their fields.
    const input = migrateOwnedFields(RichGraph.parse(extGraph()));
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
    expect(isOwned('bpmn:UserTask', 'documentation')).toBe(true);
    expect(isOwned('bpmn:Collaboration', 'documentation')).toBe(false);
    expect(isOwned('bpmn:ExclusiveGateway', 'default')).toBe(true);
    expect(isOwned('bpmn:Task', 'default')).toBe(true);
    expect(isOwned('bpmn:ScriptTask', 'script')).toBe(true);
    expect(isOwned('bpmn:UserTask', 'script')).toBe(false);
    expect(isOwned('bpmn:Message', 'name')).toBe(true);
    expect(isOwned('bpmn:Error', 'errorCode')).toBe(true);
    expect(isOwned('bpmn:MessageEventDefinition', 'messageRef')).toBe(true);
    expect(isOwned('bpmn:SendTask', 'messageRef')).toBe(true);
    expect(isOwned('bpmn:StartEvent', 'isInterrupting')).toBe(true);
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

describe('names and XML in the schema (T4, T5)', () => {
  const withExt = (value: unknown) => ({ ...extGraph(), elements: [{ id: 'S', type: 'bpmn:StartEvent', name: 'S', ext: value }], flows: [] });

  it.each(['a><evil/', 'camunda:x"><evil a="', 'a b', '1x', 'a:b:c', '', ':x', 'x:'])('rejects attribute key %j', (key) => {
    expect(RichGraph.safeParse(withExt({ attrs: { [key]: 'v' } })).success).toBe(false);
    expect(RichGraph.safeParse({ ...extGraph(), docAttrs: { attrs: { [key]: 'v' } } }).success).toBe(false);
  });

  it.each(['camunda:asyncBefore', 'x:note', 'id', 'xmlns:foo', 'a.b-c_d:e'])('accepts attribute key %j', (key) => {
    expect(RichGraph.safeParse(withExt({ attrs: { [key]: 'v' } })).success).toBe(true);
  });

  it('rejects a property name that is not an XML name, in props and inside typed values', () => {
    expect(RichGraph.safeParse(withExt({ props: { 'a"><evil/': 'v' } })).success).toBe(false);
    expect(RichGraph.safeParse(withExt({ props: { documentation: [{ $type: 'bpmn:Documentation', 'a b': 'v' }] } })).success).toBe(false);
    expect(RichGraph.safeParse(withExt({ extensions: [{ $type: 'camunda:Properties', 'x"><y': 'v' }] })).success).toBe(false);
    expect(RichGraph.safeParse(withExt({ props: { 'camunda:asyncBefore': true, messageRef: { $ref: 'Message 1' } } })).success).toBe(true);
  });

  it('rejects an invalid $attrs key inside a typed extension, at any depth', () => {
    const bad = { extensions: [{ $type: 'camunda:Properties', values: [{ $type: 'camunda:Property', $attrs: { 'x"><evil/': '1' } }] }] };
    expect(RichGraph.safeParse(withExt(bad)).success).toBe(false);
  });

  it.each(['a b', 'x"><evil/', 'a:b', '1a', 'xmlns', 'xml'])('rejects namespace prefix %j', (prefix) => {
    expect(RichGraph.safeParse({ ...extGraph(), docAttrs: { namespaces: { [prefix]: 'urn:x' } } }).success).toBe(false);
  });

  it('accepts a valid prefix and the default namespace', () => {
    const result = RichGraph.safeParse({ ...extGraph(), docAttrs: { namespaces: { '': 'urn:default', foo: 'urn:foo' } } });
    expect(result.success).toBe(true);
  });

  it('rejects a namespace URI that is not a string', () => {
    expect(RichGraph.safeParse({ ...extGraph(), docAttrs: { namespaces: { foo: 1 } } }).success).toBe(false);
  });

  it.each([
    ['unclosed element', '<a>'],
    ['closes its parent', '</bpmn:extensionElements><bpmn:task id="Injected"/><bpmn:extensionElements>'],
    ['closes definitions', '<bpmn:message id="M"/></bpmn:definitions><evil/><bpmn:definitions>'],
    ['a definitions element', '<bpmn:definitions id="D"></bpmn:definitions>'],
    ['DOCTYPE', '<!DOCTYPE d [<!ENTITY x "y">]><a/>'],
    ['ENTITY', '<!ENTITY x "y">'],
    ['entity reference', '<a>&xxe;</a>'],
    ['processing instruction', '<?xml version="1.0"?><a/>'],
    ['malformed tag', '<a b=c/>'],
    ['mismatched tags', '<a><b></a></b>'],
    ['attribute value with <', '<a b="<"/>'],
  ])('rejects raw XML: %s', (_label, raw) => {
    expect(xmlFragmentError(raw)).toBeTypeOf('string');
    expect(RichGraph.safeParse(withExt({ raw })).success).toBe(false);
    expect(RichGraph.safeParse({ ...extGraph(), definitions: { raw: [raw] } }).success).toBe(false);
  });

  it.each([
    '',
    '<foo:bar xmlns:foo="urn:foo" a="1"/>',
    '<a b=\'x"y\'>&amp;&#10;&#xA;&lt;</a><c/>',
    '<!-- a < b --><a><![CDATA[<not a tag> & ]]></a>',
    '<x:inner xmlns:x="urn:x"/>',
  ])('accepts well-formed raw XML %j', (raw) => {
    expect(xmlFragmentError(raw)).toBeUndefined();
  });
});

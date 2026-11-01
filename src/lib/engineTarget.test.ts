import { describe, expect, it } from 'vitest';
import { detectTarget } from './bpmnModdle';
import { buildDiagramXml } from '@/features/bpmn/canvasSync';
import { linkDecision } from './dmn/decisionLink';
import { fillPlaceholders, stripPlaceholders } from './enginePlaceholders';
import { hasEngineData, MIN_ENGINE_VERSION, targetSwitchBlock, withTarget } from './engineTarget';
import type { RichGraph } from './richGraphSchema';

const now = '2026-01-01T00:00:00.000Z';
const base = (): RichGraph => ({
  version: 1,
  description: 'd',
  meta: { createdAt: now, updatedAt: now, originalPrompt: '', editHistory: [] },
  process: { id: 'Process_1', name: 'P', kind: 'process' },
  elements: [
    { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
    { id: 'T', type: 'bpmn:ServiceTask', name: 'Pay' },
    { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
  ],
  flows: [
    { id: 'f1', from: 'S', to: 'T', kind: 'sequence' },
    { id: 'f2', from: 'T', to: 'E', kind: 'sequence' },
  ],
});

describe('withTarget', () => {
  it('c7: Camunda Platform and the minimum version in docAttrs', () => {
    const graph = withTarget(base(), 'c7');
    expect(graph.target).toBe('c7');
    expect(graph.docAttrs).toEqual({
      namespaces: { modeler: 'http://camunda.org/schema/modeler/1.0' },
      attrs: {
        'modeler:executionPlatform': 'Camunda Platform',
        'modeler:executionPlatformVersion': MIN_ENGINE_VERSION.c7,
      },
    });
    expect(MIN_ENGINE_VERSION.c7).toBe('7.20.0');
  });

  it('c8: Camunda Cloud and 8.6', () => {
    const graph = withTarget(base(), 'c8');
    expect(graph.docAttrs?.attrs).toEqual({
      'modeler:executionPlatform': 'Camunda Cloud',
      'modeler:executionPlatformVersion': '8.6.0',
    });
  });

  it('keeps other document attributes and the version the file declared for the same platform', () => {
    const declared: RichGraph = {
      ...base(),
      target: 'c8',
      docAttrs: {
        namespaces: { modeler: 'http://camunda.org/schema/modeler/1.0', zeebe: 'http://camunda.org/schema/zeebe/1.0' },
        attrs: { exporter: 'Camunda Modeler', 'modeler:executionPlatform': 'Camunda Cloud', 'modeler:executionPlatformVersion': '8.7.0' },
      },
    };
    const same = withTarget(declared, 'c8');
    expect(same.docAttrs?.attrs).toMatchObject({ exporter: 'Camunda Modeler', 'modeler:executionPlatformVersion': '8.7.0' });
    expect(same.docAttrs?.namespaces?.zeebe).toBeTruthy();
  });

  it('plain: drops the target and the platform attributes, keeps the rest', () => {
    const withExporter: RichGraph = { ...withTarget(base(), 'c7'), docAttrs: { ...withTarget(base(), 'c7').docAttrs, attrs: { exporter: 'x', ...withTarget(base(), 'c7').docAttrs?.attrs } } };
    const plain = withTarget(withExporter, 'none');
    expect(plain.target).toBeUndefined();
    expect(plain.docAttrs).toEqual({ attrs: { exporter: 'x' } });
    expect(withTarget(withTarget(base(), 'c7'), 'none').docAttrs).toBeUndefined();
  });

  it('the exported XML names the platform, and detectTarget reads it back', async () => {
    for (const [target, platform] of [['c7', 'Camunda Platform'], ['c8', 'Camunda Cloud']] as const) {
      const { xml } = await buildDiagramXml(withTarget(base(), target));
      expect(xml).toContain(`modeler:executionPlatform="${platform}"`);
      expect(xml).toContain(`modeler:executionPlatformVersion="${MIN_ENGINE_VERSION[target]}"`);
      expect(xml).toContain('xmlns:modeler="http://camunda.org/schema/modeler/1.0"');
      expect(detectTarget(xml)).toBe(target);
    }
    expect((await buildDiagramXml(base())).xml).not.toContain('modeler:');
  });
});

describe('targetSwitchBlock', () => {
  const c7 = withTarget(base(), 'c7');
  const c8 = withTarget(base(), 'c8');

  it('a plain or empty diagram may go to either engine', () => {
    expect(targetSwitchBlock(base(), 'c7')).toBeNull();
    expect(targetSwitchBlock(base(), 'c8')).toBeNull();
    expect(targetSwitchBlock(null, 'c8')).toBeNull();
  });

  it('Camunda 7 and 8 never switch to each other, with or without data', () => {
    expect(targetSwitchBlock(c7, 'c8')).toBe('engine-to-engine');
    expect(targetSwitchBlock(c8, 'c7')).toBe('engine-to-engine');
    expect(targetSwitchBlock(fillPlaceholders(c8).graph, 'c7')).toBe('engine-to-engine');
  });

  it('the same target is no switch', () => {
    expect(targetSwitchBlock(c7, 'c7')).toBeNull();
  });

  it('an engine diagram goes back to plain only without engine data', () => {
    expect(targetSwitchBlock(c7, 'none')).toBeNull();
    const withData: RichGraph = {
      ...c7,
      elements: c7.elements.map((e) => (e.id === 'T' ? { ...e, ext: { props: { 'camunda:topic': 'pay' } } } : e)),
    };
    expect(hasEngineData(withData)).toBe(true);
    expect(targetSwitchBlock(withData, 'none')).toBe('has-engine-data');
    const c8Data: RichGraph = {
      ...c8,
      elements: c8.elements.map((e) => (e.id === 'T' ? { ...e, ext: { extensions: [{ $type: 'zeebe:TaskDefinition', type: 'pay' }] } } : e)),
    };
    expect(targetSwitchBlock(c8Data, 'none')).toBe('has-engine-data');
  });

  describe('a Business Rule Task linked to a decision', () => {
    const withBrt = (target: 'none' | 'c7' | 'c8'): RichGraph => {
      const graph = withTarget(base(), target);
      return { ...graph, elements: graph.elements.map((e) => (e.id === 'T' ? { ...e, type: 'bpmn:BusinessRuleTask' as const } : e)) };
    };
    const linked = (target: 'none' | 'c7' | 'c8'): RichGraph => {
      const result = linkDecision(withBrt(target), 'T', { decisionId: 'dish' });
      if (!result.ok) throw new Error(result.reason);
      return result.graph;
    };

    it.each(['c7', 'c8'] as const)('%s: the link is engine data, so the diagram cannot go back to plain', (target) => {
      expect(hasEngineData(linked(target))).toBe(true);
      expect(targetSwitchBlock(linked(target), 'none')).toBe('has-engine-data');
    });

    it('an unlinked Business Rule Task with only the app placeholder still goes back to plain', () => {
      for (const target of ['c7', 'c8'] as const) {
        const placeholder = fillPlaceholders(withBrt(target)).graph;
        expect(targetSwitchBlock(stripPlaceholders(placeholder), 'none')).toBeNull();
      }
    });

    it('plain: the studio attribute is no engine data and the diagram may go to either engine', () => {
      const plain = linked('none');
      expect(plain.elements.find((e) => e.id === 'T')?.ext?.attrs).toEqual({ 'studio:decisionRef': 'dish' });
      expect(hasEngineData(plain)).toBe(false);
      expect(targetSwitchBlock(plain, 'c7')).toBeNull();
      expect(targetSwitchBlock(plain, 'c8')).toBeNull();
    });

    it('settings of the diagram\'s decisions block the move to plain too, and only that move', () => {
      expect(targetSwitchBlock(c7, 'none', true)).toBe('has-engine-data');
      expect(targetSwitchBlock(c8, 'none', true)).toBe('has-engine-data');
      expect(targetSwitchBlock(c7, 'none', false)).toBeNull();
      expect(targetSwitchBlock(c7, 'c8', true)).toBe('engine-to-engine');
      expect(targetSwitchBlock(base(), 'c8', true)).toBeNull();
    });
  });

  it('data of the other namespace is not engine data of this target', () => {
    const foreign: RichGraph = {
      ...c7,
      elements: c7.elements.map((e) => (e.id === 'T' ? { ...e, ext: { props: { 'signavio:x': 'y' } } } : e)),
    };
    expect(hasEngineData(foreign)).toBe(false);
  });

  it('standard fields of the graph are not engine data: ref, roots with a code, script and its language', () => {
    for (const target of ['c7', 'c8'] as const) {
      const standard: RichGraph = {
        ...withTarget(base(), target),
        elements: [
          { id: 'S', type: 'bpmn:StartEvent', name: 'S' },
          { id: 'T', type: 'bpmn:ScriptTask', name: 'Calc', script: 'x = 1', scriptFormat: 'groovy', description: 'doc' },
          { id: 'M', type: 'bpmn:IntermediateCatchEvent', name: 'Wait', eventDefinition: 'message', ref: 'Message_1' },
          { id: 'X', type: 'bpmn:BoundaryEvent', name: 'Fail', eventDefinition: 'error', ref: 'Error_1', attachedTo: 'T' },
          { id: 'E', type: 'bpmn:EndEvent', name: 'E' },
        ],
        messages: [{ id: 'Message_1', name: 'Reply' }],
        errors: [{ id: 'Error_1', name: 'Failed', code: 'E42' }],
      };
      expect(hasEngineData(standard)).toBe(false);
      expect(targetSwitchBlock(standard, 'none')).toBeNull();
    }
  });

  it('engine data on a message, signal, error or escalation root still blocks the way back', () => {
    const c8WithRoot: RichGraph = {
      ...c8,
      messages: [
        { id: 'Message_1', name: 'Reply', ext: { extensions: [{ $type: 'zeebe:Subscription', correlationKey: '=orderId' }] } },
      ],
    };
    expect(hasEngineData(c8WithRoot)).toBe(true);
    expect(targetSwitchBlock(c8WithRoot, 'none')).toBe('has-engine-data');
    // A root the app made for a placeholder (with its subscription key) leaves with it.
    const placeheld = fillPlaceholders({
      ...c8,
      elements: [
        ...c8.elements,
        { id: 'M', type: 'bpmn:IntermediateCatchEvent', name: 'Reply', eventDefinition: 'message' },
      ],
    }).graph;
    expect(placeheld.messages?.[0].ext).toBeDefined();
    expect(targetSwitchBlock(stripPlaceholders(placeheld), 'none')).toBeNull();
  });

  it('placeholders alone do not block the way back, once stripped', () => {
    const filled = fillPlaceholders(c7).graph;
    expect(hasEngineData(filled)).toBe(true);
    expect(targetSwitchBlock(stripPlaceholders(filled), 'none')).toBeNull();
    expect(withTarget(stripPlaceholders(filled), 'none')).toEqual(base());
  });
});
